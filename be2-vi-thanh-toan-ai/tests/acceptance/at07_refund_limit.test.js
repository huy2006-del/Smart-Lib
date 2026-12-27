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

async function createPaidJob(userId, amount, { provider = 'MOMO', retryTo = null } = {}) {
  const jobId = crypto.randomUUID();
  const createRes = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': `at07-pay-${jobId}` },
    body: { userId, refType: 'PRINT_JOB', refId: jobId, amount, provider },
  });
  assert.equal(createRes.status, 201);
  const be1PaymentRef = createRes.body.paymentRef;

  let finalRef = be1PaymentRef;
  if (retryTo) {
    const studentTok = signStudentToken({ id: userId });
    const retryRes = await ctx.requestJson(`/payments/${be1PaymentRef}/retry`, {
      method: 'POST',
      headers: { authorization: `Bearer ${studentTok}`, 'idempotency-key': `at07-retry-${jobId}` },
      body: { provider: retryTo },
    });
    assert.equal(retryRes.status, 201);
    finalRef = retryRes.body.paymentRef;
  }

  const simRes = await ctx.requestJson(`/payments/${finalRef}/sandbox-simulate`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: { status: 'SUCCESS' },
  });
  assert.equal(simRes.status, 200);

  const paymentRow = await ctx.requestJson(`/payments/${finalRef}`, {
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
  });
  assert.equal(paymentRow.status, 200);

  ctx.mockBe1.state.jobs.set(jobId, {
    id: jobId,
    user_id: userId,
    amount_captured: amount,
    amount_paid: amount,
    status: 'PARTIAL',
    has_error_log: true,
    free_sheets_used: 0,
    payment_ref: be1PaymentRef,
  });

  return { jobId, payment: paymentRow.body, be1PaymentRef };
}

test('AT-07: refund_limit CRUD, auto-approved vs per-action/per-day, SELF_REFUND, free_sheets & NEEDS_ADMIN_*', async () => {
  const readerId = crypto.randomUUID();
  const librarianId = crypto.randomUUID();
  const accountantId = crypto.randomUUID();
  const adminId = crypto.randomUUID();

  const librarianTok = signStaffToken({ id: librarianId, role: 'LIBRARIAN', mfa: true });
  const accountantTok = signStaffToken({ id: accountantId, role: 'ACCOUNTANT', mfa: true });
  const adminTok = signStaffToken({ id: adminId, role: 'ADMIN', mfa: true });

  // 1. CRUD /refund-limits (RBAC & validation)
  const badLimit = await ctx.requestJson('/refund-limits', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { staffId: librarianId, perAction: 30000, perDay: 20000 },
  });
  assert.equal(badLimit.status, 400);

  const forbiddenSetLimit = await ctx.requestJson(`/refund-limits/${librarianId}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { perAction: 10000, perDay: 20000 },
  });
  assert.equal(forbiddenSetLimit.status, 403);

  const postLimit = await ctx.requestJson('/refund-limits', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { staffId: librarianId, perAction: 10000, perDay: 15000 },
  });
  assert.equal(postLimit.status, 201);

  // Cập nhật lại qua PUT /refund-limits/:staffId -> đóng cấu hình cũ, áp dụng perAction=12000, perDay=18000
  const putLimit = await ctx.requestJson(`/refund-limits/${librarianId}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { perAction: 12000, perDay: 18000 },
  });
  assert.equal(putLimit.status, 200);
  assert.equal(putLimit.body.perAction, 12000);
  assert.equal(putLimit.body.perDay, 18000);

  const listLimits = await ctx.requestJson(`/refund-limits?staffId=${librarianId}&activeOnly=true`, {
    headers: { authorization: `Bearer ${accountantTok}` },
  });
  assert.equal(listLimits.status, 200);
  assert.equal(listLimits.body.items.length, 1);

  const myLimit1 = await ctx.requestJson('/refund-limits/me', {
    headers: { authorization: `Bearer ${librarianTok}` },
  });
  assert.equal(myLimit1.status, 200);
  assert.equal(myLimit1.body.configured, true);
  assert.equal(myLimit1.body.remainingToday, 18000);

  // 2. SELF_REFUND -> 403 + ghi audit SELF_REFUND_ATTEMPT
  const selfJobId = crypto.randomUUID();
  ctx.mockBe1.state.jobs.set(selfJobId, {
    id: selfJobId,
    user_id: librarianId,
    amount_captured: 5000,
    status: 'PARTIAL',
    has_error_log: true,
  });
  const selfRefundRes = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: selfJobId, reason: 'Tự hoàn cho chính mình' },
  });
  assert.equal(selfRefundRes.status, 403);
  assert.equal(selfRefundRes.body.code, 'SELF_REFUND');

  const selfAudit = await ctx.db.query(
    `SELECT action, target_ref FROM audit_log WHERE staff_id = $1 AND action = 'SELF_REFUND_ATTEMPT'`,
    [librarianId]
  );
  assert.equal(selfAudit.rowCount, 1);

  // 3. Auto-approved trong hạn mức (10000 <= perAction 12000 & <= perDay 18000) -> 201 COMPLETED + ledger_entry
  const jobAuto = await createPaidJob(readerId, 10000);
  const autoRes = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: jobAuto.jobId, reason: 'Kẹt giấy có log lỗi từ máy' },
  });
  assert.equal(autoRes.status, 201);
  assert.equal(autoRes.body.status, 'COMPLETED');
  assert.equal(autoRes.body.refund.paymentId, jobAuto.payment.id);
  assert.ok(autoRes.body.ledgerEntry);
  assert.equal(autoRes.body.ledgerEntry.entryType, 'REFUND_OUTFLOW');

  // 4. Vượt perDay (10000 đã dùng + 10000 mới = 20000 > perDay 18000) -> 202 PENDING_APPROVAL (REFUND_OVER_LIMIT)
  const jobOverDay = await createPaidJob(readerId, 10000);
  const overDayRes = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: jobOverDay.jobId, reason: 'Vượt tổng hạn mức ngày' },
  });
  assert.equal(overDayRes.status, 202);
  assert.equal(overDayRes.body.status, 'PENDING_APPROVAL');
  assert.equal(overDayRes.body.approval.actionType, 'REFUND_OVER_LIMIT');
  assert.equal(overDayRes.body.refund.status, 'PENDING');

  // 5. Vượt perAction (15000 > perAction 12000) -> 202 PENDING_APPROVAL (REFUND_OVER_LIMIT)
  const jobOverAction = await createPaidJob(readerId, 15000);
  const overActionRes = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: jobOverAction.jobId, reason: 'Vượt hạn mức mỗi lần' },
  });
  assert.equal(overActionRes.status, 202);
  assert.equal(overActionRes.body.approval.actionType, 'REFUND_OVER_LIMIT');

  // 6. Lệnh in 100% free_sheets (amount = 0, payment_id = NULL) -> 201 COMPLETED không ghi ledger
  const freeJobId = crypto.randomUUID();
  ctx.mockBe1.state.jobs.set(freeJobId, {
    id: freeJobId,
    user_id: readerId,
    amount_captured: 0,
    amount_paid: 0,
    status: 'PARTIAL',
    has_error_log: true,
    free_sheets_used: 8,
  });
  const freeRes = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: freeJobId, amount: 0, reason: 'Hoàn 8 tờ miễn phí' },
  });
  assert.equal(freeRes.status, 201);
  assert.equal(freeRes.body.refund.amount, 0);
  assert.equal(freeRes.body.refund.paymentId, null);
  assert.equal(freeRes.body.refund.freeSheets, 8);
  assert.equal(freeRes.body.ledgerEntry, null);

  // 7. BE 1 NEEDS_ADMIN_NO_ERROR_LOG & NEEDS_ADMIN_READER_LIMIT -> actionType = 'OTHER' + payload.refundActionType
  const jobNoLog = await createPaidJob(readerId, 5000);
  ctx.mockBe1.state.jobs.get(jobNoLog.jobId).has_error_log = false;
  const noLogRes = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: jobNoLog.jobId, reason: 'Không có log lỗi từ agent' },
  });
  assert.equal(noLogRes.status, 202);
  assert.equal(noLogRes.body.approval.actionType, 'OTHER');
  assert.equal(noLogRes.body.approval.payload.refundActionType, 'REFUND_NO_ERROR_LOG');

  const jobReaderLimit = await createPaidJob(readerId, 5000);
  ctx.mockBe1.state.jobs.get(jobReaderLimit.jobId).reader_30d_exceeded = true;
  const readerLimitRes = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: jobReaderLimit.jobId, reason: 'Bạn đọc vượt hạn mức hoàn 30 ngày' },
  });
  assert.equal(readerLimitRes.status, 202);
  assert.equal(readerLimitRes.body.approval.actionType, 'OTHER');
  assert.equal(readerLimitRes.body.approval.payload.refundActionType, 'REFUND_READER_LIMIT');
});

test('AT-07: Concurrent duplicate refund bị chặn bởi uq_refund_job_active, đồng bộ REJECTED/CANCELLED & POST /payments/:ref/refunds', async () => {
  const readerId = crypto.randomUUID();
  const librarianId = crypto.randomUUID();
  const adminId = crypto.randomUUID();

  const librarianTok = signStaffToken({ id: librarianId, role: 'LIBRARIAN', mfa: true });
  const adminTok = signStaffToken({ id: adminId, role: 'ADMIN', mfa: true });

  await ctx.requestJson(`/refund-limits/${librarianId}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { perAction: 10000, perDay: 100000 },
  });

  // 1. Concurrent duplicate job refund (khác Idempotency-Key nhưng cùng jobId) -> tối đa 1 refund active
  const concJob = await createPaidJob(readerId, 20000);
  const concResults = await Promise.all([
    ctx.requestJson('/refunds', {
      method: 'POST',
      headers: { authorization: `Bearer ${librarianTok}`, 'idempotency-key': `at07-c1-${concJob.jobId}` },
      body: { jobId: concJob.jobId, reason: 'Concurrent 1' },
    }),
    ctx.requestJson('/refunds', {
      method: 'POST',
      headers: { authorization: `Bearer ${librarianTok}`, 'idempotency-key': `at07-c2-${concJob.jobId}` },
      body: { jobId: concJob.jobId, reason: 'Concurrent 2' },
    }),
    ctx.requestJson('/refunds', {
      method: 'POST',
      headers: { authorization: `Bearer ${librarianTok}`, 'idempotency-key': `at07-c3-${concJob.jobId}` },
      body: { jobId: concJob.jobId, reason: 'Concurrent 3' },
    }),
  ]);
  const createdCount = concResults.filter((r) => r.status === 202).length;
  const conflictCount = concResults.filter((r) => r.status === 409).length;
  assert.equal(createdCount, 1);
  assert.equal(conflictCount, 2);

  const dbRefunds = await ctx.db.query(`SELECT COUNT(*)::int AS total FROM refund WHERE job_id = $1`, [
    concJob.jobId,
  ]);
  assert.equal(dbRefunds.rows[0].total, 1);

  const pendingApprovalId = concResults.find((r) => r.status === 202).body.approval.id;
  const pendingRefundId = concResults.find((r) => r.status === 202).body.refund.id;

  // 2. REJECTED approval -> GET /refunds/:id đồng bộ thành REJECTED -> cho phép gửi lại đề xuất mới
  const rejectRes = await ctx.requestJson(`/approvals/${pendingApprovalId}/decision`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { decision: 'REJECTED', note: 'Yêu cầu bổ sung ảnh kẹt giấy' },
  });
  assert.equal(rejectRes.status, 200);
  assert.equal(rejectRes.body.status, 'REJECTED');

  const syncedRejected = await ctx.requestJson(`/refunds/${pendingRefundId}`, {
    headers: { authorization: `Bearer ${librarianTok}` },
  });
  assert.equal(syncedRejected.status, 200);
  assert.equal(syncedRejected.body.status, 'REJECTED');

  // Gửi lại sau khi REJECTED (số tiền 8000 trong hạn mức -> auto-complete)
  const retryAfterReject = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: concJob.jobId, amount: 8000, reason: 'Hoàn lại 8000đ theo thực tế' },
  });
  assert.equal(retryAfterReject.status, 201);
  assert.equal(retryAfterReject.body.refund.status, 'COMPLETED');

  // 3. CANCELLED approval -> đồng bộ thành CANCELLED -> cho phép gửi lại
  const cancelJob = await createPaidJob(readerId, 25000);
  const firstCancelReq = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: cancelJob.jobId, reason: 'Đề xuất sẽ hủy' },
  });
  assert.equal(firstCancelReq.status, 202);

  const cancelAppr = await ctx.requestJson(`/approvals/${firstCancelReq.body.approval.id}/cancel`, {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { note: 'Nhập nhầm lý do' },
  });
  assert.equal(cancelAppr.status, 200);
  assert.equal(cancelAppr.body.status, 'CANCELLED');

  const listAfterCancel = await ctx.requestJson(`/refunds?jobId=${cancelJob.jobId}`, {
    headers: { authorization: `Bearer ${librarianTok}` },
  });
  assert.equal(listAfterCancel.status, 200);
  assert.equal(listAfterCancel.body.items[0].status, 'CANCELLED');

  const resendAfterCancel = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { jobId: cancelJob.jobId, amount: 10000, reason: 'Gửi lại sau khi hủy' },
  });
  assert.equal(resendAfterCancel.status, 201);

  // 4. POST /payments/:ref/refunds tra cứu theo `be1_payment_ref` sau khi retry payment
  const retriedJob = await createPaidJob(readerId, 30000, { provider: 'MOMO', retryTo: 'VIETQR' });
  const partialRefund = await ctx.requestJson(`/payments/${retriedJob.be1PaymentRef}/refunds`, {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at07-payref-rf-1-${retriedJob.jobId}`,
    },
    body: { amount: 12000, reason: 'PRINT_PARTIAL' },
  });
  assert.equal(partialRefund.status, 201);
  assert.ok(partialRefund.body.refundRef);
  assert.equal(partialRefund.body.paymentId, retriedJob.payment.id);

  // Vượt quá số tiền còn lại (12000 + 20000 > 30000) -> 422 REFUND_EXCEEDS_PAYMENT
  const exceedRefund = await ctx.requestJson(`/payments/${retriedJob.be1PaymentRef}/refunds`, {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at07-payref-rf-2-${retriedJob.jobId}`,
    },
    body: { amount: 20000, reason: 'PRINT_PARTIAL' },
  });
  assert.equal(exceedRefund.status, 422);
  assert.equal(exceedRefund.body.code, 'REFUND_EXCEEDS_PAYMENT');

  // Giao dịch đang PENDING -> 409 PAYMENT_NOT_SUCCEEDED
  const pendingPayJobId = crypto.randomUUID();
  const pendingPay = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': `at07-pend-${pendingPayJobId}` },
    body: { userId: readerId, refType: 'PRINT_JOB', refId: pendingPayJobId, amount: 10000 },
  });
  const pendRefund = await ctx.requestJson(`/payments/${pendingPay.body.paymentRef}/refunds`, {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN, 'idempotency-key': `at07-pend-rf-${pendingPayJobId}` },
    body: { amount: 5000, reason: 'TEST' },
  });
  assert.equal(pendRefund.status, 409);
  assert.equal(pendRefund.body.code, 'PAYMENT_NOT_SUCCEEDED');
});
