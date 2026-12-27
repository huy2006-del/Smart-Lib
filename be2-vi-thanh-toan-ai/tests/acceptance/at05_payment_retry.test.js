import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import {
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

test('AT-05: POST /payments (default MOMO), retry (VIETQR/MOMO), HMAC webhook, dedup, SQ-05 & sandbox-simulate', async () => {
  const userId = crypto.randomUUID();
  const otherUserId = crypto.randomUUID();
  const jobId = crypto.randomUUID();
  const staffId = crypto.randomUUID();

  const studentTok = signStudentToken({ id: userId });
  const otherStudentTok = signStudentToken({ id: otherUserId });
  const librarianTok = signStaffToken({ id: staffId, role: 'LIBRARIAN', mfa: true });

  ctx.mockBe1.state.jobs.set(jobId, {
    id: jobId,
    user_id: userId,
    amount_held: 18000,
    amount_paid: 0,
    status: 'AWAITING_PAYMENT',
    payment_ref: null,
  });

  // 1. BE 1 gọi POST /payments KHÔNG truyền `provider` -> mặc định MOMO, trả cả payUrl & qrContent
  const createRes = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at05-create-${jobId}`,
    },
    body: {
      userId,
      refType: 'PRINT_JOB',
      refId: jobId,
      amount: 18000,
      description: 'Smart-Lib in P-AT05',
    },
  });
  assert.equal(createRes.status, 201);
  const originalPaymentRef = createRes.body.paymentRef;
  assert.ok(originalPaymentRef);
  assert.ok(createRes.body.payUrl);
  assert.ok(createRes.body.qrContent);
  assert.ok(createRes.body.expiresAt);

  // Ghi nhận payment_ref ở mock BE 1 giống lenh_in.py thật
  ctx.mockBe1.state.jobs.get(jobId).payment_ref = originalPaymentRef;

  const detail1 = await ctx.requestJson(`/payments/${originalPaymentRef}`, {
    headers: { authorization: `Bearer ${studentTok}` },
  });
  assert.equal(detail1.status, 200);
  assert.equal(detail1.body.provider, 'MOMO');
  assert.equal(detail1.body.be1PaymentRef, originalPaymentRef);
  assert.equal(detail1.body.status, 'PENDING');

  // Chặn bạn đọc khác xem giao dịch
  const forbiddenDetail = await ctx.requestJson(`/payments/${originalPaymentRef}`, {
    headers: { authorization: `Bearer ${otherStudentTok}` },
  });
  assert.equal(forbiddenDetail.status, 403);

  // 2. Tạo thêm payment khi đang còn PENDING chưa hết hạn -> 409 PAYMENT_PENDING_EXISTS
  const pendingDup = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at05-dup-pending-${jobId}`,
    },
    body: { userId, refType: 'PRINT_JOB', refId: jobId, amount: 18000 },
  });
  assert.equal(pendingDup.status, 409);
  assert.equal(pendingDup.body.code, 'PAYMENT_PENDING_EXISTS');

  // 3. Retry sang VIETQR -> expire PENDING cũ, tạo attempt 2 giữ nguyên be1_payment_ref
  const retryVietqr = await ctx.requestJson(`/payments/${originalPaymentRef}/retry`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${studentTok}`,
      'idempotency-key': `at05-retry-vqr-${jobId}`,
    },
    body: { provider: 'VIETQR' },
  });
  assert.equal(retryVietqr.status, 201);
  assert.notEqual(retryVietqr.body.paymentRef, originalPaymentRef);
  assert.equal(retryVietqr.body.be1PaymentRef, originalPaymentRef);
  assert.equal(retryVietqr.body.attempt, 2);

  // Retry lần 3 sang MOMO qua quyền LIBRARIAN + 2FA
  const retryMomo = await ctx.requestJson(`/payments/${retryVietqr.body.paymentRef}/retry`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${librarianTok}`,
      'idempotency-key': `at05-retry-momo-${jobId}`,
    },
    body: { provider: 'MOMO' },
  });
  assert.equal(retryMomo.status, 201);
  assert.equal(retryMomo.body.be1PaymentRef, originalPaymentRef);
  assert.equal(retryMomo.body.attempt, 3);

  // Kiểm tra trong PostgreSQL: 2 attempt đầu đã EXPIRED, attempt 3 đang PENDING với parent_payment_id
  const dbRows = await ctx.db.query(
    `SELECT id, provider, status, be1_payment_ref, parent_payment_id FROM payment WHERE job_id = $1 ORDER BY created_at ASC`,
    [jobId]
  );
  assert.equal(dbRows.rowCount, 3);
  assert.equal(dbRows.rows[0].status, 'EXPIRED');
  assert.equal(dbRows.rows[1].status, 'EXPIRED');
  assert.equal(dbRows.rows[2].status, 'PENDING');
  assert.equal(dbRows.rows[2].parent_payment_id, retryVietqr.body.paymentRef);
  assert.equal(dbRows.rows[2].be1_payment_ref, originalPaymentRef);

  // 4. Chặn bạn đọc khác retry -> 403
  const otherRetry = await ctx.requestJson(`/payments/${retryMomo.body.paymentRef}/retry`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${otherStudentTok}`,
      'idempotency-key': `at05-retry-other-${jobId}`,
    },
    body: {},
  });
  assert.equal(otherRetry.status, 403);

  // 5. Webhook chữ ký HMAC sai -> 401 INVALID_WEBHOOK_SIGNATURE + ghi payment_notification(verified=false) & audit_log
  const badWebhookPayload = {
    eventKey: `at05-bad-sig-${jobId}`,
    paymentRef: retryMomo.body.paymentRef,
    status: 'SUCCESS',
    amount: 18000,
  };
  const badSigRes = await ctx.requestJson('/payments/webhooks/momo', {
    method: 'POST',
    headers: { 'x-signature': '0000deadbeef' },
    body: badWebhookPayload,
  });
  assert.equal(badSigRes.status, 401);
  assert.equal(badSigRes.body.code, 'INVALID_WEBHOOK_SIGNATURE');

  const invalidNotif = await ctx.db.query(
    `SELECT verified FROM payment_notification WHERE payment_id = $1 AND verified = false`,
    [retryMomo.body.paymentRef]
  );
  assert.equal(invalidNotif.rowCount, 1);

  const invalidAudit = await ctx.db.query(
    `SELECT action FROM audit_log WHERE action = 'PAYMENT_WEBHOOK_INVALID' AND target_id = $1`,
    [retryMomo.body.paymentRef]
  );
  assert.equal(invalidAudit.rowCount, 1);

  // 6. Webhook sai số tiền -> 422 PAYMENT_AMOUNT_MISMATCH
  const mismatchPayload = {
    eventKey: `at05-mismatch-${jobId}`,
    paymentRef: retryMomo.body.paymentRef,
    status: 'SUCCESS',
    amount: 99999,
  };
  const mismatchSig = ctx.signWebhook('MOMO', mismatchPayload);
  const mismatchRes = await ctx.requestJson('/payments/webhooks/momo', {
    method: 'POST',
    headers: { 'x-signature': mismatchSig },
    body: mismatchPayload,
  });
  assert.equal(mismatchRes.status, 422);
  assert.equal(mismatchRes.body.code, 'PAYMENT_AMOUNT_MISMATCH');

  // 7. Webhook HMAC hợp lệ -> 200 SUCCESS, ghi ledger PAYMENT_INFLOW & gọi SQ-05 BE 1 với original be1_payment_ref!
  ctx.mockBe1.resetCalls();
  const goodPayload = {
    eventKey: `at05-ok-${jobId}`,
    paymentRef: retryMomo.body.paymentRef,
    status: 'SUCCESS',
    amount: 18000,
  };
  const goodSig = ctx.signWebhook('MOMO', goodPayload);
  const whOk = await ctx.requestJson('/payments/webhooks/momo', {
    method: 'POST',
    headers: { 'x-signature': goodSig },
    body: goodPayload,
  });
  assert.equal(whOk.status, 200);
  assert.equal(whOk.body.ok, true);
  assert.equal(whOk.body.replayed, false);
  assert.equal(whOk.body.status, 'SUCCESS');
  assert.equal(whOk.body.be1PaymentRef, originalPaymentRef);

  // Kiểm tra ledger_entry PAYMENT_INFLOW
  const ledgerRes = await ctx.db.query(
    `SELECT entry_type, amount FROM ledger_entry WHERE payment_id = $1`,
    [retryMomo.body.paymentRef]
  );
  assert.equal(ledgerRes.rowCount, 1);
  assert.equal(ledgerRes.rows[0].entry_type, 'PAYMENT_INFLOW');
  assert.equal(Number(ledgerRes.rows[0].amount), 18000);

  // Kiểm tra mock BE 1 nhận SQ-05 với payment_ref = originalPaymentRef
  const be1SuccCalls = ctx.mockBe1.getCalls('POST', `/internal/payments/print-jobs/${jobId}/succeeded`);
  assert.equal(be1SuccCalls.length, 1);
  assert.equal(be1SuccCalls[0].body.payment_ref, originalPaymentRef);
  assert.equal(be1SuccCalls[0].body.amount, 18000);
  assert.equal(ctx.mockBe1.state.jobs.get(jobId).status, 'HELD');

  // 8. Duplicate webhook eventKey -> 200 replayed: true, không gọi BE 1 lần 2
  const whDup = await ctx.requestJson('/payments/webhooks/momo', {
    method: 'POST',
    headers: { 'x-signature': goodSig },
    body: goodPayload,
  });
  assert.equal(whDup.status, 200);
  assert.equal(whDup.body.replayed, true);
  assert.equal(ctx.mockBe1.getCalls('POST', `/internal/payments/print-jobs/${jobId}/succeeded`).length, 1);

  // 9. Sau khi SUCCESS -> chặn tạo mới & chặn retry với 409 PAYMENT_ALREADY_SUCCEEDED
  const postAfterSuccess = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at05-after-succ-${jobId}`,
    },
    body: { userId, refType: 'PRINT_JOB', refId: jobId, amount: 18000 },
  });
  assert.equal(postAfterSuccess.status, 409);
  assert.equal(postAfterSuccess.body.code, 'PAYMENT_ALREADY_SUCCEEDED');

  const retryAfterSuccess = await ctx.requestJson(`/payments/${originalPaymentRef}/retry`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${studentTok}`,
      'idempotency-key': `at05-retry-after-succ-${jobId}`,
    },
    body: { provider: 'VIETQR' },
  });
  assert.equal(retryAfterSuccess.status, 409);
  assert.equal(retryAfterSuccess.body.code, 'PAYMENT_ALREADY_SUCCEEDED');

  // 10. GET /payments lọc theo jobId, status, provider
  const listRes = await ctx.requestJson(`/payments?jobId=${jobId}&status=SUCCESS&provider=MOMO`, {
    headers: { authorization: `Bearer ${studentTok}` },
  });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.items.length, 1);
  assert.equal(listRes.body.items[0].id, retryMomo.body.paymentRef);
});

test('AT-05: FAILED webhook notification, auto-expire PENDING cũ, và sandbox-simulate cho FINE', async () => {
  const userId = crypto.randomUUID();
  const failedJobId = crypto.randomUUID();
  const expiredJobId = crypto.randomUUID();
  const fineId = crypto.randomUUID();
  const studentTok = signStudentToken({ id: userId });

  ctx.mockBe1.state.jobs.set(failedJobId, {
    id: failedJobId,
    user_id: userId,
    amount_held: 10000,
    status: 'AWAITING_PAYMENT',
    payment_ref: null,
  });

  // 1. Webhook FAILED -> cập nhật FAILED & báo BE 1 failed với be1_payment_ref
  const pFail = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at05-fail-${failedJobId}`,
    },
    body: { userId, refType: 'PRINT_JOB', refId: failedJobId, amount: 10000, provider: 'VIETQR' },
  });
  assert.equal(pFail.status, 201);
  ctx.mockBe1.state.jobs.get(failedJobId).payment_ref = pFail.body.paymentRef;

  const failPayload = {
    eventKey: `at05-ev-fail-${failedJobId}`,
    paymentRef: pFail.body.paymentRef,
    status: 'FAILED',
    reason: 'User cancelled',
  };
  const failSig = ctx.signWebhook('VIETQR', failPayload);
  const failRes = await ctx.requestJson('/payments/webhooks/vietqr', {
    method: 'POST',
    headers: { 'x-signature': failSig },
    body: failPayload,
  });
  assert.equal(failRes.status, 200);
  assert.equal(failRes.body.status, 'FAILED');
  assert.equal(ctx.mockBe1.state.jobs.get(failedJobId).status, 'CANCELLED');
  assert.equal(
    ctx.mockBe1.getCalls('POST', `/internal/payments/print-jobs/${failedJobId}/failed`).length,
    1
  );

  // 2. PENDING quá expires_at -> POST /payments mới tự chuyển EXPIRED và tạo giao dịch mới
  const pExp = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at05-exp-1-${expiredJobId}`,
    },
    body: { userId, refType: 'PRINT_JOB', refId: expiredJobId, amount: 7000 },
  });
  assert.equal(pExp.status, 201);

  await ctx.db.query(`UPDATE payment SET expires_at = now() - interval '5 minutes' WHERE id = $1`, [
    pExp.body.paymentRef,
  ]);

  const pExpNew = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at05-exp-2-${expiredJobId}`,
    },
    body: { userId, refType: 'PRINT_JOB', refId: expiredJobId, amount: 7000, provider: 'VIETQR' },
  });
  assert.equal(pExpNew.status, 201);
  assert.notEqual(pExpNew.body.paymentRef, pExp.body.paymentRef);

  const oldRow = await ctx.db.query(`SELECT status FROM payment WHERE id = $1`, [pExp.body.paymentRef]);
  assert.equal(oldRow.rows[0].status, 'EXPIRED');

  // 3. FINE payment + sandbox-simulate -> gọi notifyFinePaymentSucceeded
  ctx.mockBe1.state.fines.set(fineId, { id: fineId, user_id: userId, amount: 25000, status: 'UNPAID' });
  const pFine = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at05-fine-${fineId}`,
    },
    body: { userId, refType: 'FINE', refId: fineId, amount: 25000, provider: 'MOMO' },
  });
  assert.equal(pFine.status, 201);

  const simRes = await ctx.requestJson(`/payments/${pFine.body.paymentRef}/sandbox-simulate`, {
    method: 'POST',
    headers: { authorization: `Bearer ${studentTok}` },
    body: { status: 'SUCCESS' },
  });
  assert.equal(simRes.status, 200);
  assert.equal(simRes.body.status, 'SUCCESS');
  assert.equal(ctx.mockBe1.state.fines.get(fineId).status, 'PAID');
  assert.equal(ctx.mockBe1.getCalls('POST', `/internal/payments/fines/${fineId}/succeeded`).length, 1);
});

test('AT-05 Regression: webhook muộn (SUCCESS/FAILED) nhắm attempt1 EXPIRED không cướp attempt2 đang PENDING', async () => {
  const userId = crypto.randomUUID();
  const jobId = crypto.randomUUID();
  const studentTok = signStudentToken({ id: userId });

  ctx.mockBe1.state.jobs.set(jobId, {
    id: jobId,
    user_id: userId,
    amount_held: 14000,
    amount_paid: 0,
    status: 'AWAITING_PAYMENT',
    payment_ref: null,
  });

  // 1. Tạo attempt1 (MOMO) và retry sang attempt2 (VIETQR)
  const att1Res = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at05-late-wh-att1-${jobId}`,
    },
    body: { userId, refType: 'PRINT_JOB', refId: jobId, amount: 14000, provider: 'MOMO' },
  });
  assert.equal(att1Res.status, 201);
  const attempt1Id = att1Res.body.paymentRef;
  ctx.mockBe1.state.jobs.get(jobId).payment_ref = attempt1Id;

  const att2Res = await ctx.requestJson(`/payments/${attempt1Id}/retry`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${studentTok}`,
      'idempotency-key': `at05-late-wh-att2-${jobId}`,
    },
    body: { provider: 'VIETQR' },
  });
  assert.equal(att2Res.status, 201);
  const attempt2Id = att2Res.body.paymentRef;
  assert.notEqual(attempt2Id, attempt1Id);
  assert.equal(att2Res.body.be1PaymentRef, attempt1Id);

  ctx.mockBe1.resetCalls();

  // 2. Webhook SUCCESS muộn nhắm attempt1.id -> không chuyển attempt2, attempt1 vẫn EXPIRED
  const lateSuccessPayload = {
    eventKey: `at05-late-succ-${jobId}`,
    paymentRef: attempt1Id,
    status: 'SUCCESS',
    amount: 14000,
  };
  const lateSuccessSig = ctx.signWebhook('MOMO', lateSuccessPayload);
  const lateSuccessRes = await ctx.requestJson('/payments/webhooks/momo', {
    method: 'POST',
    headers: { 'x-signature': lateSuccessSig },
    body: lateSuccessPayload,
  });
  assert.equal(lateSuccessRes.status, 200);
  assert.equal(lateSuccessRes.body.paymentRef, attempt1Id);
  assert.equal(lateSuccessRes.body.status, 'EXPIRED');

  // 3. Webhook FAILED muộn nhắm attempt1.id -> không hủy attempt2, attempt1 vẫn EXPIRED
  const lateFailPayload = {
    eventKey: `at05-late-fail-${jobId}`,
    paymentRef: attempt1Id,
    status: 'FAILED',
    reason: 'Late timeout from MOMO',
  };
  const lateFailSig = ctx.signWebhook('MOMO', lateFailPayload);
  const lateFailRes = await ctx.requestJson('/payments/webhooks/momo', {
    method: 'POST',
    headers: { 'x-signature': lateFailSig },
    body: lateFailPayload,
  });
  assert.equal(lateFailRes.status, 200);
  assert.equal(lateFailRes.body.paymentRef, attempt1Id);
  assert.equal(lateFailRes.body.status, 'EXPIRED');

  const midRows = await ctx.db.query(
    `SELECT id, status FROM payment WHERE job_id = $1 ORDER BY created_at ASC`,
    [jobId]
  );
  assert.equal(midRows.rowCount, 2);
  assert.equal(midRows.rows[0].id, attempt1Id);
  assert.equal(midRows.rows[0].status, 'EXPIRED');
  assert.equal(midRows.rows[1].id, attempt2Id);
  assert.equal(midRows.rows[1].status, 'PENDING');
  assert.equal(ctx.mockBe1.getCalls('POST', `/internal/payments/print-jobs/${jobId}/`).length, 0);

  // 4. Webhook SUCCESS nhắm attempt2.id -> hoàn tất bình thường và báo BE 1 với original attempt1Id
  const att2Payload = {
    eventKey: `at05-att2-succ-${jobId}`,
    paymentRef: attempt2Id,
    status: 'SUCCESS',
    amount: 14000,
  };
  const att2Sig = ctx.signWebhook('VIETQR', att2Payload);
  const att2WhRes = await ctx.requestJson('/payments/webhooks/vietqr', {
    method: 'POST',
    headers: { 'x-signature': att2Sig },
    body: att2Payload,
  });
  assert.equal(att2WhRes.status, 200);
  assert.equal(att2WhRes.body.paymentRef, attempt2Id);
  assert.equal(att2WhRes.body.be1PaymentRef, attempt1Id);
  assert.equal(att2WhRes.body.status, 'SUCCESS');

  const finalRows = await ctx.db.query(
    `SELECT id, status FROM payment WHERE job_id = $1 ORDER BY created_at ASC`,
    [jobId]
  );
  assert.equal(finalRows.rows[0].status, 'EXPIRED');
  assert.equal(finalRows.rows[1].status, 'SUCCESS');

  const succCalls = ctx.mockBe1.getCalls('POST', `/internal/payments/print-jobs/${jobId}/succeeded`);
  assert.equal(succCalls.length, 1);
  assert.equal(succCalls[0].body.payment_ref, attempt1Id);
});
