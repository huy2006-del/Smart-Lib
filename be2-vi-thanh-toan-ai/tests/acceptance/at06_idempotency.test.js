import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  SEED_IDS,
  TEST_SERVICE_TOKEN,
  signStaffToken,
  signStudentToken,
  startAcceptanceContext,
} from './helpers.js';

let ctx;

before(async () => {
  ctx = await startAcceptanceContext();
});

after(async () => {
  if (ctx) await ctx.close();
});

test('AT-06: Idempotency-Key replay, conflict (409) & concurrent requests cho payments, retry, refunds, printer jobs & audit-logs', async () => {
  const userId = crypto.randomUUID();
  const librarianId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  const studentTok = signStudentToken({ id: userId });
  const librarianTok = signStaffToken({ id: librarianId, role: 'LIBRARIAN', mfa: true });
  const adminTok = signStaffToken({ id: adminId, role: 'ADMIN', mfa: true });

  // Thiết lập hạn mức hoàn tiền cho librarian để POST /refunds auto-complete
  const setLimit = await ctx.requestJson(`/refund-limits/${librarianId}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { perAction: 50000, perDay: 200000 },
  });
  assert.equal(setLimit.status, 200);

  // -------------------------------------------------------------------------
  // 1. POST /payments: replay, conflict (409) & concurrency
  // -------------------------------------------------------------------------
  const payJobId = crypto.randomUUID();
  const payKey = `at06-pay-${payJobId}`;
  const payBody = { userId, refType: 'PRINT_JOB', refId: payJobId, amount: 12000, description: 'AT-06 pay' };

  const pay1 = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': payKey },
    body: payBody,
  });
  assert.equal(pay1.status, 201);

  const payReplay = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': payKey },
    body: payBody,
  });
  assert.equal(payReplay.status, 201);
  assert.equal(payReplay.headers.get('idempotent-replayed'), 'true');
  assert.equal(payReplay.body.paymentRef, pay1.body.paymentRef);

  const payConflict = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': payKey },
    body: { ...payBody, amount: 15000 },
  });
  assert.equal(payConflict.status, 409);
  assert.equal(payConflict.body.code, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD');

  // Concurrent POST /payments với cùng Idempotency-Key mới (pg_advisory_xact_lock -> 0 lỗi 409)
  const concPayJobId = crypto.randomUUID();
  const concPayKey = `at06-conc-pay-${concPayJobId}`;
  const concPayBody = { userId, refType: 'PRINT_JOB', refId: concPayJobId, amount: 9000 };
  const concPayPair = await Promise.all([
    ctx.requestJson('/payments', {
      method: 'POST',
      headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': concPayKey },
      body: concPayBody,
    }),
    ctx.requestJson('/payments', {
      method: 'POST',
      headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': concPayKey },
      body: concPayBody,
    }),
  ]);
  assert.ok(concPayPair.every((r) => r.status === 201), 'Concurrent POST /payments không được trả 409');
  assert.equal(concPayPair.filter((r) => r.headers.get('idempotent-replayed') !== 'true').length, 1);
  assert.equal(concPayPair.filter((r) => r.headers.get('idempotent-replayed') === 'true').length, 1);
  assert.equal(concPayPair[0].body.paymentRef, concPayPair[1].body.paymentRef);
  const concPayDb = await ctx.db.query(`SELECT COUNT(*)::int AS total FROM payment WHERE job_id = $1`, [
    concPayJobId,
  ]);
  assert.equal(concPayDb.rows[0].total, 1);

  // -------------------------------------------------------------------------
  // 2. POST /payments/:ref/retry: replay, conflict (409) & concurrency
  // -------------------------------------------------------------------------
  const retryKey = `at06-retry-${payJobId}`;
  const retry1 = await ctx.requestJson(`/payments/${pay1.body.paymentRef}/retry`, {
    method: 'POST',
    headers: { authorization: `Bearer ${studentTok}`, 'idempotency-key': retryKey },
    body: { provider: 'VIETQR' },
  });
  assert.equal(retry1.status, 201);

  const retryReplay = await ctx.requestJson(`/payments/${pay1.body.paymentRef}/retry`, {
    method: 'POST',
    headers: { authorization: `Bearer ${studentTok}`, 'idempotency-key': retryKey },
    body: { provider: 'VIETQR' },
  });
  assert.equal(retryReplay.status, 201);
  assert.equal(retryReplay.headers.get('idempotent-replayed'), 'true');
  assert.equal(retryReplay.body.paymentRef, retry1.body.paymentRef);

  const retryConflict = await ctx.requestJson(`/payments/${pay1.body.paymentRef}/retry`, {
    method: 'POST',
    headers: { authorization: `Bearer ${studentTok}`, 'idempotency-key': retryKey },
    body: { provider: 'MOMO' },
  });
  assert.equal(retryConflict.status, 409);
  assert.equal(retryConflict.body.code, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD');

  // Concurrent retry trên concPayJobId (pg_advisory_xact_lock -> 0 lỗi 409)
  const concRetryTarget = concPayPair[0].body.paymentRef;
  const concRetryKey = `at06-conc-retry-${concPayJobId}`;
  const concRetryResults = await Promise.all(
    Array.from({ length: 4 }, () =>
      ctx.requestJson(`/payments/${concRetryTarget}/retry`, {
        method: 'POST',
        headers: { authorization: `Bearer ${studentTok}`, 'idempotency-key': concRetryKey },
        body: { provider: 'VIETQR' },
      })
    )
  );
  assert.ok(concRetryResults.every((r) => r.status === 201));
  assert.equal(concRetryResults.filter((r) => r.headers.get('idempotent-replayed') !== 'true').length, 1);
  assert.equal(concRetryResults.filter((r) => r.headers.get('idempotent-replayed') === 'true').length, 3);
  const concRetryDb = await ctx.db.query(
    `SELECT COUNT(*)::int AS total FROM payment WHERE job_id = $1 AND status = 'PENDING'`,
    [concPayJobId]
  );
  assert.equal(concRetryDb.rows[0].total, 1);

  // -------------------------------------------------------------------------
  // 3. POST /refunds: replay, conflict (409) & concurrency
  // -------------------------------------------------------------------------
  const refundJobId = crypto.randomUUID();
  const refundPayRes = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': `at06-rf-pay-${refundJobId}` },
    body: { userId, refType: 'PRINT_JOB', refId: refundJobId, amount: 10000 },
  });
  assert.equal(refundPayRes.status, 201);
  const simSuccess = await ctx.requestJson(`/payments/${refundPayRes.body.paymentRef}/sandbox-simulate`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: { status: 'SUCCESS' },
  });
  assert.equal(simSuccess.status, 200);

  ctx.mockBe1.state.jobs.set(refundJobId, {
    id: refundJobId,
    user_id: userId,
    amount_captured: 10000,
    amount_paid: 10000,
    status: 'PARTIAL',
    has_error_log: true,
    free_sheets_used: 0,
  });

  const rfKey = `at06-refund-${refundJobId}`;
  const rfBody = { jobId: refundJobId, amount: 10000, reason: 'Kẹt giấy AT-06' };
  const rf1 = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}`, 'idempotency-key': rfKey },
    body: rfBody,
  });
  assert.equal(rf1.status, 201);

  const rfReplay = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}`, 'idempotency-key': rfKey },
    body: rfBody,
  });
  assert.equal(rfReplay.status, 200);
  assert.equal(rfReplay.headers.get('idempotent-replayed'), 'true');
  assert.equal(rfReplay.body.refund.id, rf1.body.refund.id);

  const rfConflict = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}`, 'idempotency-key': rfKey },
    body: { ...rfBody, amount: 5000 },
  });
  assert.equal(rfConflict.status, 409);
  assert.equal(rfConflict.body.code, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD');

  // Concurrent POST /refunds trên job khác
  const concRfJobId = crypto.randomUUID();
  const concRfPay = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': `at06-conc-rf-pay-${concRfJobId}` },
    body: { userId, refType: 'PRINT_JOB', refId: concRfJobId, amount: 8000 },
  });
  await ctx.requestJson(`/payments/${concRfPay.body.paymentRef}/sandbox-simulate`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: { status: 'SUCCESS' },
  });
  ctx.mockBe1.state.jobs.set(concRfJobId, {
    id: concRfJobId,
    user_id: userId,
    amount_captured: 8000,
    amount_paid: 8000,
    status: 'PARTIAL',
    has_error_log: true,
    free_sheets_used: 0,
  });

  const concRfKey = `at06-conc-rf-${concRfJobId}`;
  const concRfResults = await Promise.all(
    Array.from({ length: 4 }, () =>
      ctx.requestJson('/refunds', {
        method: 'POST',
        headers: { authorization: `Bearer ${librarianTok}`, 'idempotency-key': concRfKey },
        body: { jobId: concRfJobId, amount: 8000, reason: 'Concurrent AT-06' },
      })
    )
  );
  assert.ok(concRfResults.every((r) => [200, 201, 409].includes(r.status)));
  assert.ok(concRfResults.some((r) => r.status === 201));
  const concRfDb = await ctx.db.query(`SELECT COUNT(*)::int AS total FROM refund WHERE job_id = $1`, [
    concRfJobId,
  ]);
  assert.equal(concRfDb.rows[0].total, 1);

  // -------------------------------------------------------------------------
  // 4. POST /payments/:ref/refunds: replay, conflict (409) & concurrency
  // -------------------------------------------------------------------------
  const payRefJobId = crypto.randomUUID();
  const payRefCreate = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': `at06-prf-pay-${payRefJobId}` },
    body: { userId, refType: 'PRINT_JOB', refId: payRefJobId, amount: 20000 },
  });
  await ctx.requestJson(`/payments/${payRefCreate.body.paymentRef}/sandbox-simulate`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: { status: 'SUCCESS' },
  });

  const prfKey = `at06-prf-${payRefJobId}`;
  const prfBody = { amount: 6000, reason: 'PRINT_PARTIAL' };
  const prf1 = await ctx.requestJson(`/payments/${payRefCreate.body.paymentRef}/refunds`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': prfKey },
    body: prfBody,
  });
  assert.equal(prf1.status, 201);

  const prfReplay = await ctx.requestJson(`/payments/${payRefCreate.body.paymentRef}/refunds`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': prfKey },
    body: prfBody,
  });
  assert.equal(prfReplay.status, 200);
  assert.equal(prfReplay.headers.get('idempotent-replayed'), 'true');
  assert.equal(prfReplay.body.refundRef, prf1.body.refundRef);

  const prfConflict = await ctx.requestJson(`/payments/${payRefCreate.body.paymentRef}/refunds`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': prfKey },
    body: { amount: 7000, reason: 'PRINT_PARTIAL' },
  });
  assert.equal(prfConflict.status, 409);
  assert.equal(prfConflict.body.code, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD');

  const concPrfKey = `at06-conc-prf-${payRefJobId}`;
  const concPrfResults = await Promise.all(
    Array.from({ length: 4 }, () =>
      ctx.requestJson(`/payments/${payRefCreate.body.paymentRef}/refunds`, {
        method: 'POST',
        headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': concPrfKey },
        body: { amount: 4000, reason: 'CONCURRENT_PARTIAL' },
      })
    )
  );
  assert.ok(concPrfResults.every((r) => [200, 201, 409].includes(r.status)));
  assert.ok(concPrfResults.some((r) => r.status === 201));
  const concPrfDb = await ctx.db.query(
    `SELECT COUNT(*)::int AS total FROM refund WHERE idempotency_key = $1`,
    [concPrfKey]
  );
  assert.equal(concPrfDb.rows[0].total, 1);

  // -------------------------------------------------------------------------
  // 5. POST /printers/:id/jobs: replay, conflict (409) & concurrency
  // -------------------------------------------------------------------------
  const dispatchJobId = crypto.randomUUID();
  const dispatchKey = `at06-dispatch-${dispatchJobId}`;
  const dispatchBody = {
    jobId: dispatchJobId,
    jobCode: `P-${dispatchJobId.slice(0, 6)}`,
    downloadUrl: 'https://minio.local/test.pdf',
    sheets: 5,
    options: { paper_size: 'A4', color: 'BW', duplex: false },
  };

  const d1 = await ctx.requestJson(`/printers/${SEED_IDS.PRINTER_1}/jobs`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': dispatchKey },
    body: dispatchBody,
  });
  assert.equal(d1.status, 201);

  const dReplay = await ctx.requestJson(`/printers/${SEED_IDS.PRINTER_1}/jobs`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': dispatchKey },
    body: dispatchBody,
  });
  assert.equal(dReplay.status, 200);
  assert.equal(dReplay.headers.get('idempotent-replayed'), 'true');
  assert.equal(dReplay.body.dispatchRef, d1.body.dispatchRef);

  const dConflict = await ctx.requestJson(`/printers/${SEED_IDS.PRINTER_1}/jobs`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': dispatchKey },
    body: { ...dispatchBody, sheets: 99 },
  });
  assert.equal(dConflict.status, 409);
  assert.equal(dConflict.body.code, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD');

  const concDispatchJobId = crypto.randomUUID();
  const concDispatchKey = `at06-conc-dispatch-${concDispatchJobId}`;
  const concDispatchPair = await Promise.all([
    ctx.requestJson(`/printers/${SEED_IDS.PRINTER_1}/jobs`, {
      method: 'POST',
      headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': concDispatchKey },
      body: { ...dispatchBody, jobId: concDispatchJobId, jobCode: `P-${concDispatchJobId.slice(0, 6)}` },
    }),
    ctx.requestJson(`/printers/${SEED_IDS.PRINTER_1}/jobs`, {
      method: 'POST',
      headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': concDispatchKey },
      body: { ...dispatchBody, jobId: concDispatchJobId, jobCode: `P-${concDispatchJobId.slice(0, 6)}` },
    }),
  ]);
  const createdDispatch = concDispatchPair.filter((r) => r.status === 201);
  const replayedDispatch = concDispatchPair.filter(
    (r) => r.status === 200 && r.headers.get('idempotent-replayed') === 'true'
  );
  assert.equal(createdDispatch.length, 1, 'Concurrent POST /printers/:id/jobs phải có đúng 1 response 201');
  assert.equal(replayedDispatch.length, 1, 'Concurrent POST /printers/:id/jobs phải có đúng 1 replay 200 + Idempotent-Replayed: true');
  assert.equal(createdDispatch[0].body.dispatchRef, replayedDispatch[0].body.dispatchRef);
  const concDispatchDb = await ctx.db.query(
    `SELECT COUNT(*)::int AS total FROM printer_job_dispatch WHERE idempotency_key = $1`,
    [concDispatchKey]
  );
  assert.equal(concDispatchDb.rows[0].total, 1);

  // -------------------------------------------------------------------------
  // 6. POST /audit-logs: replay & concurrent deduplication
  // -------------------------------------------------------------------------
  const auditKey = `at06-audit-${crypto.randomUUID()}`;
  const auditBody = {
    actorId: userId,
    action: 'AT06_AUDIT_TEST',
    targetType: 'PRINT_JOB',
    targetId: payJobId,
    ip: '127.0.0.1',
  };

  const a1 = await ctx.requestJson('/audit-logs', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': auditKey },
    body: auditBody,
  });
  assert.equal(a1.status, 201);

  const aReplay = await ctx.requestJson('/audit-logs', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': auditKey },
    body: auditBody,
  });
  assert.equal(aReplay.status, 200);
  assert.equal(aReplay.headers.get('idempotent-replayed'), 'true');
  assert.equal(aReplay.body.id, a1.body.id);

  const concAuditKey = `at06-conc-audit-${crypto.randomUUID()}`;
  const concAuditResults = await Promise.all(
    Array.from({ length: 5 }, () =>
      ctx.requestJson('/audit-logs', {
        method: 'POST',
        headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': concAuditKey },
        body: auditBody,
      })
    )
  );
  assert.ok(concAuditResults.every((r) => [200, 201].includes(r.status)));
  const concAuditDb = await ctx.db.query(
    `SELECT COUNT(*)::int AS total FROM audit_log WHERE idempotency_key = $1`,
    [concAuditKey]
  );
  assert.equal(concAuditDb.rows[0].total, 1);
});
