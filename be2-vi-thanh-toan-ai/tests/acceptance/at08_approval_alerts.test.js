import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  TEST_SERVICE_TOKEN,
  signStaffToken,
  startAcceptanceContext,
} from './helpers.js';

let ctx;
const createdTestAgentIds = [];

before(async () => {
  ctx = await startAcceptanceContext({ alertRefundThreshold: 5, alertMfaThreshold: 5 });
});

after(async () => {
  if (ctx) {
    if (createdTestAgentIds.length > 0) {
      await ctx.db.query(`UPDATE site_agent SET online = true WHERE id = ANY($1::uuid[])`, [
        createdTestAgentIds,
      ]);
    }
    await ctx.close();
  }
});

async function createSucceededPaymentJob(userId, amount, overrides = {}) {
  const jobId = crypto.randomUUID();
  const payRes = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': `at08-pay-${jobId}` },
    body: { userId, refType: 'PRINT_JOB', refId: jobId, amount, provider: 'MOMO' },
  });
  assert.equal(payRes.status, 201);

  const simRes = await ctx.requestJson(`/payments/${payRes.body.paymentRef}/sandbox-simulate`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: { status: 'SUCCESS' },
  });
  assert.equal(simRes.status, 200);

  ctx.mockBe1.state.jobs.set(jobId, {
    id: jobId,
    user_id: userId,
    amount_captured: amount,
    amount_paid: amount,
    status: 'PARTIAL',
    has_error_log: true,
    free_sheets_used: 0,
    payment_ref: payRes.body.paymentRef,
    ...overrides,
  });

  return { jobId, paymentRef: payRes.body.paymentRef };
}

test('AT-08: handlerRegistry, ACCOUNTANT vs ADMIN RBAC, SQ-07 retry-failed, self-approval block & UC-48 6 nhóm cảnh báo', async () => {
  const readerId = crypto.randomUUID();
  const librarianId = crypto.randomUUID();
  const accountantId = crypto.randomUUID();
  const adminId = crypto.randomUUID();

  ctx.mockBe1.state.adminIds.add(adminId);

  const librarianTok = signStaffToken({ id: librarianId, role: 'LIBRARIAN', mfa: true });
  const accountantTok = signStaffToken({ id: accountantId, role: 'ACCOUNTANT', mfa: true });
  const adminTok = signStaffToken({ id: adminId, role: 'ADMIN', mfa: true });

  // Thiết lập hạn mức nhỏ cho librarian để phát sinh REFUND_OVER_LIMIT
  await ctx.requestJson(`/refund-limits/${librarianId}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { perAction: 5000, perDay: 20000 },
  });

  // -------------------------------------------------------------------------
  // 1. REFUND_OVER_LIMIT: ACCOUNTANT được duyệt, handlerRegistry chạy SQ-07 & ghi ledger
  // -------------------------------------------------------------------------
  const job1 = await createSucceededPaymentJob(readerId, 15000);
  const rf1 = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: job1.jobId, reason: 'Vượt hạn mức cần kế toán duyệt' },
  });
  assert.equal(rf1.status, 202);
  assert.equal(rf1.body.approval.actionType, 'REFUND_OVER_LIMIT');

  const accApprove = await ctx.requestJson(`/approvals/${rf1.body.approval.id}/decision`, {
    method: 'POST',
    headers: { authorization: `Bearer ${accountantTok}` },
    body: { decision: 'APPROVED', note: 'Kế toán duyệt hợp lệ' },
  });
  assert.equal(accApprove.status, 200);
  assert.equal(accApprove.body.status, 'APPROVED');
  assert.equal(accApprove.body.executionStatus, 'SUCCEEDED');

  const rf1After = await ctx.requestJson(`/refunds/${rf1.body.refund.id}`, {
    headers: { authorization: `Bearer ${librarianTok}` },
  });
  assert.equal(rf1After.status, 200);
  assert.equal(rf1After.body.status, 'COMPLETED');
  assert.equal(rf1After.body.approvedBy, accountantId);

  const rf1Ledger = await ctx.db.query(`SELECT entry_type, amount FROM ledger_entry WHERE refund_id = $1`, [
    rf1.body.refund.id,
  ]);
  assert.equal(rf1Ledger.rowCount, 1);
  assert.equal(rf1Ledger.rows[0].entry_type, 'REFUND_OUTFLOW');
  assert.equal(Number(rf1Ledger.rows[0].amount), 15000);

  // -------------------------------------------------------------------------
  // 2. OTHER (REFUND_NO_ERROR_LOG / REFUND_READER_LIMIT): chặn ACCOUNTANT (403), ADMIN duyệt OK + SQ-07
  // -------------------------------------------------------------------------
  const job2 = await createSucceededPaymentJob(readerId, 12000, { has_error_log: false });
  const rf2 = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: job2.jobId, reason: 'Không có log lỗi máy in' },
  });
  assert.equal(rf2.status, 202);
  assert.equal(rf2.body.approval.actionType, 'OTHER');
  assert.equal(rf2.body.approval.payload.refundActionType, 'REFUND_NO_ERROR_LOG');

  const accBlocked = await ctx.requestJson(`/approvals/${rf2.body.approval.id}/decision`, {
    method: 'POST',
    headers: { authorization: `Bearer ${accountantTok}` },
    body: { decision: 'APPROVED', note: 'Kế toán thử duyệt' },
  });
  assert.equal(accBlocked.status, 403);
  assert.equal(accBlocked.body.code, 'INSUFFICIENT_APPROVAL_ROLE');

  const admApprove = await ctx.requestJson(`/approvals/${rf2.body.approval.id}/decision`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { decision: 'APPROVED', note: 'Admin xác minh và duyệt' },
  });
  assert.equal(admApprove.status, 200);
  assert.equal(admApprove.body.executionStatus, 'SUCCEEDED');

  const be1RecordCall = ctx.mockBe1.recordedRefunds
    ? ctx.mockBe1.recordedRefunds
    : ctx.mockBe1.state.recordedRefunds;
  const job2Call = be1RecordCall.find((c) => c.job_id === job2.jobId);
  assert.ok(job2Call);
  assert.equal(job2Call.idemKey, `approval:${rf2.body.approval.id}`);
  assert.equal(job2Call.body.approved_by, adminId);

  // -------------------------------------------------------------------------
  // 3. Chặn tự duyệt (Self-approval 403 + audit SELF_APPROVAL_ATTEMPT)
  // -------------------------------------------------------------------------
  const adminSelfProposal = await ctx.requestJson('/approvals', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      actionType: 'REFUND_OVER_LIMIT',
      targetRef: `print_job:${crypto.randomUUID()}`,
      reason: 'Đề xuất để test tự duyệt',
      amount: 10000,
    },
  });
  assert.equal(adminSelfProposal.status, 201);

  const selfApprove = await ctx.requestJson(`/approvals/${adminSelfProposal.body.id}/decision`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { decision: 'APPROVED' },
  });
  assert.equal(selfApprove.status, 403);
  assert.equal(selfApprove.body.code, 'SELF_APPROVAL_FORBIDDEN');

  // -------------------------------------------------------------------------
  // 4. SQ-07 Callback FAILED -> phát hiện APPROVAL_EXECUTION_FAILED -> POST /approvals/retry-failed khôi phục
  // -------------------------------------------------------------------------
  const job3 = await createSucceededPaymentJob(readerId, 9000);
  const rf3 = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: job3.jobId, reason: 'Kiểm tra retry SQ-07' },
  });
  assert.equal(rf3.status, 202);

  ctx.mockBe1.state.failNextRefund = true;
  const failedExecApprove = await ctx.requestJson(`/approvals/${rf3.body.approval.id}/decision`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { decision: 'APPROVED', note: 'BE 1 đang gián đoạn' },
  });
  assert.equal(failedExecApprove.status, 200);
  assert.equal(failedExecApprove.body.status, 'APPROVED');
  assert.equal(failedExecApprove.body.executionStatus, 'FAILED');

  // -------------------------------------------------------------------------
  // 5. Tạo đủ 6 nhóm bất thường cho UC-48 /alerts/evaluate trên PostgreSQL thật
  // -------------------------------------------------------------------------
  // (a) SELF_REFUND_ATTEMPT
  const selfRefundJobId = crypto.randomUUID();
  ctx.mockBe1.state.jobs.set(selfRefundJobId, {
    id: selfRefundJobId,
    user_id: librarianId,
    amount_captured: 5000,
    status: 'PARTIAL',
    has_error_log: true,
  });
  const selfRfRes = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: selfRefundJobId, reason: 'Thử tự hoàn tiền' },
  });
  assert.equal(selfRfRes.status, 403);

  // (b) REFUND_BURST (5+ hành động hoàn tiền trong 24h cho cùng staffId)
  const burstStaffId = crypto.randomUUID();
  for (let i = 0; i < 5; i += 1) {
    const res = await ctx.requestJson('/audit-logs', {
      method: 'POST',
      headers: { 'x-service-token': TEST_SERVICE_TOKEN },
      body: {
        actorId: burstStaffId,
        action: 'PRINT_REFUND_MANUAL',
        targetType: 'PRINT_JOB',
        targetId: crypto.randomUUID(),
        sourceService: 'BE1',
      },
    });
    assert.equal(res.status, 201);
  }

  // (c) MFA_BRUTE_FORCE (5+ lần MFA_INVALID trong 1h)
  const mfaVictimId = crypto.randomUUID();
  for (let i = 0; i < 5; i += 1) {
    const res = await ctx.requestJson('/audit-logs', {
      method: 'POST',
      headers: { 'x-service-token': TEST_SERVICE_TOKEN },
      body: {
        actorId: mfaVictimId,
        action: 'MFA_INVALID',
        targetType: 'USER',
        targetId: mfaVictimId,
        ip: '10.10.10.88',
        sourceService: 'BE1',
      },
    });
    assert.equal(res.status, 201);
  }

  // (d) PAYMENT_WEBHOOK_INVALID
  const badWebhookRes = await ctx.requestJson('/payments/webhooks/momo', {
    method: 'POST',
    headers: { 'x-signature': 'tampered-hmac-signature' },
    body: {
      eventKey: `at08-bad-wh-${crypto.randomUUID()}`,
      paymentRef: job3.paymentRef,
      status: 'SUCCESS',
      amount: 9000,
    },
  });
  assert.equal(badWebhookRes.status, 401);

  // (e) PRINTER_ERROR_BURST (máy in chuyển ERROR/OFFLINE >= 3 lần + agent offline)
  const testCampusId = crypto.randomUUID();
  const regAgent = await ctx.requestJson('/agents/register', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      campusId: testCampusId,
      name: 'AT-08 Alert Agent',
      version: '2.0.0',
      printers: [{ qrCode: `SLP1.AT08-${Date.now().toString().slice(-6)}`, name: 'AT08 Printer' }],
    },
  });
  assert.equal(regAgent.status, 201);
  const testAgentId = regAgent.body.agent.id;
  const testPrinterId = regAgent.body.printers[0].id;
  createdTestAgentIds.push(testAgentId);

  for (const st of ['ERROR', 'READY', 'ERROR', 'READY', 'OFFLINE']) {
    const pSt = await ctx.requestJson(`/printers/${testPrinterId}/status`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${adminTok}` },
      body: { status: st, reason: 'AT-08 test spike' },
    });
    assert.equal(pSt.status, 200);
  }

  // Đánh dấu agent offline
  const hbOffline = await ctx.requestJson(`/agents/${testAgentId}/heartbeat`, {
    method: 'POST',
    headers: { 'x-agent-token': regAgent.body.agentToken },
    body: { online: false },
  });
  assert.equal(hbOffline.status, 200);

  // -------------------------------------------------------------------------
  // 6. Chạy POST /alerts/evaluate -> kiểm tra đủ 6 nhóm bất thường, GET /alerts, acknowledge, resolve & reopen
  // -------------------------------------------------------------------------
  const eval1 = await ctx.requestJson('/alerts/evaluate', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { windowHours: 24, printerErrorThreshold: 3 },
  });
  assert.equal(eval1.status, 200);
  assert.ok(eval1.body.evaluated >= 7);

  const detectedTypes = new Set(eval1.body.items.map((a) => a.alertType));
  for (const expectedType of [
    'REFUND_BURST',
    'SELF_REFUND_ATTEMPT',
    'SELF_APPROVAL_ATTEMPT',
    'MFA_BRUTE_FORCE',
    'APPROVAL_EXECUTION_FAILED',
    'PAYMENT_WEBHOOK_INVALID',
    'PRINTER_ERROR_BURST',
  ]) {
    assert.ok(detectedTypes.has(expectedType), `Thiếu cảnh báo loại ${expectedType}`);
  }

  // Khôi phục APPROVAL_EXECUTION_FAILED bằng POST /approvals/retry-failed
  const batchRetry = await ctx.requestJson('/approvals/retry-failed', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { limit: 50 },
  });
  assert.equal(batchRetry.status, 200);
  const retriedItem = batchRetry.body.items.find((i) => i.id === rf3.body.approval.id);
  assert.ok(retriedItem);
  assert.equal(retriedItem.executionStatus, 'SUCCEEDED');

  const rf3After = await ctx.requestJson(`/refunds/${rf3.body.refund.id}`, {
    headers: { authorization: `Bearer ${librarianTok}` },
  });
  assert.equal(rf3After.status, 200);
  assert.equal(rf3After.body.status, 'COMPLETED');

  // Lọc GET /alerts theo alertType & status
  const webhookAlerts = await ctx.requestJson(
    '/alerts?alertType=PAYMENT_WEBHOOK_INVALID&status=OPEN&page=1&pageSize=20',
    { headers: { authorization: `Bearer ${adminTok}` } }
  );
  assert.equal(webhookAlerts.status, 200);
  const targetAlert = webhookAlerts.body.items.find((a) => a.payload?.subject === job3.paymentRef);
  assert.ok(targetAlert);

  // Acknowledge OPEN -> ACKNOWLEDGED
  const ackRes = await ctx.requestJson(`/alerts/${targetAlert.id}/acknowledge`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { note: 'Đang kiểm tra chữ ký giả mạo' },
  });
  assert.equal(ackRes.status, 200);
  assert.equal(ackRes.body.status, 'ACKNOWLEDGED');
  assert.equal(ackRes.body.acknowledgedBy, adminId);

  // Acknowledge lần 2 -> 409 ALERT_STATUS_CONFLICT
  const ackDup = await ctx.requestJson(`/alerts/${targetAlert.id}/acknowledge`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {},
  });
  assert.equal(ackDup.status, 409);
  assert.equal(ackDup.body.code, 'ALERT_STATUS_CONFLICT');

  // Resolve ACKNOWLEDGED -> RESOLVED
  const resolveRes = await ctx.requestJson(`/alerts/${targetAlert.id}/resolve`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { resolutionNote: 'Đã xác nhận chặn IP giả mạo' },
  });
  assert.equal(resolveRes.status, 200);
  assert.equal(resolveRes.body.status, 'RESOLVED');
  assert.equal(resolveRes.body.resolvedBy, adminId);

  // Resolve lần 2 -> 409 ALERT_ALREADY_RESOLVED
  const resolveDup = await ctx.requestJson(`/alerts/${targetAlert.id}/resolve`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {},
  });
  assert.equal(resolveDup.status, 409);
  assert.equal(resolveDup.body.code, 'ALERT_ALREADY_RESOLVED');

  // Kiểm tra ghi audit_log cho acknowledge & resolve
  const alertAudits = await ctx.db.query(
    `SELECT action FROM audit_log WHERE target_id = $1 ORDER BY created_at ASC`,
    [targetAlert.id]
  );
  assert.deepEqual(
    alertAudits.rows.map((r) => r.action),
    ['SECURITY_ALERT_ACKNOWLEDGED', 'SECURITY_ALERT_RESOLVED']
  );

  // Tái diễn sau khi RESOLVED -> evaluate mở lại thành OPEN!
  const badWebhookAgain = await ctx.requestJson('/payments/webhooks/momo', {
    method: 'POST',
    headers: { 'x-signature': 'tampered-hmac-signature-2' },
    body: {
      eventKey: `at08-bad-wh-2-${crypto.randomUUID()}`,
      paymentRef: job3.paymentRef,
      status: 'SUCCESS',
      amount: 9000,
    },
  });
  assert.equal(badWebhookAgain.status, 401);

  const evalReopen = await ctx.requestJson('/alerts/evaluate', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { windowHours: 24, printerErrorThreshold: 3 },
  });
  assert.equal(evalReopen.status, 200);
  assert.ok(evalReopen.body.reopened >= 1);
  const reopenedItem = evalReopen.body.items.find((a) => a.id === targetAlert.id);
  assert.ok(reopenedItem);
  assert.equal(reopenedItem.status, 'OPEN');
  assert.equal(reopenedItem.resolvedAt, null);
  assert.equal(reopenedItem.acknowledgedAt, null);
});
