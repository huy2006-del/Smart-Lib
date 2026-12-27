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
  ctx = await startAcceptanceContext({ alertMfaThreshold: 5 });
});

after(async () => {
  if (ctx) await ctx.close();
});

test('BE1-BE2 HTTP E2E (BE2_MODE=http): Quote -> Pay -> Retry -> Webhook -> QR -> Dispatch -> Heartbeat -> Events -> Refund -> Approval -> Alerts', async () => {
  const studentId = crypto.randomUUID();
  const librarianId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  const campusId = crypto.randomUUID();
  const jobId = crypto.randomUUID();
  const jobCode = `P-E2E-${jobId.slice(0, 6).toUpperCase()}`;

  ctx.mockBe1.state.adminIds.add(adminId);
  const studentTok = signStudentToken({ id: studentId, group: 'STUDENT' });
  const librarianTok = signStaffToken({ id: librarianId, role: 'LIBRARIAN', mfa: true });
  const adminTok = signStaffToken({ id: adminId, role: 'ADMIN', mfa: true });

  // 0. Health & W2 OpenAPI spec
  const health = await ctx.requestJson('/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.paymentMode, 'PER_JOB');
  assert.ok(health.body.registeredApprovalActions.includes('REFUND_OVER_LIMIT'));

  const oa2 = await ctx.requestJson('/openapi.w2.json');
  assert.equal(oa2.status, 200);
  assert.ok(oa2.body.paths['/prices/quote']);
  assert.ok(oa2.body.paths['/alerts/evaluate']);

  // 1. SQ-03: BE 1 gọi POST /prices/quote (10 tờ A4 ĐT 1 mặt sinh viên = 5000đ)
  const quoteRes = await ctx.requestJson('/prices/quote', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: {
      userId: studentId,
      userGroup: 'STUDENT',
      paperSize: 'A4',
      color: 'BW',
      duplex: false,
      freeSheets: 2,
      paidSheets: 10,
    },
  });
  assert.equal(quoteRes.status, 200);
  assert.equal(quoteRes.body.unitPrice, 500);
  assert.equal(quoteRes.body.total, 5000);
  assert.ok(quoteRes.body.priceSnapshotId);

  // BE 1 khởi tạo print_job trạng thái AWAITING_PAYMENT
  ctx.mockBe1.state.jobs.set(jobId, {
    id: jobId,
    code: jobCode,
    user_id: studentId,
    campus_id: campusId,
    sheets_planned: 12,
    free_sheets_used: 2,
    amount_held: quoteRes.body.total,
    amount_paid: 0,
    amount_captured: 0,
    status: 'AWAITING_PAYMENT',
    payment_ref: null,
    events: [],
  });

  // 2. SQ-03: BE 1 gọi POST /payments (không truyền provider -> mặc định MOMO)
  const payRes = await ctx.requestJson('/payments', {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `${jobId}:pay`,
    },
    body: {
      userId: studentId,
      refType: 'PRINT_JOB',
      refId: jobId,
      amount: quoteRes.body.total,
      description: `Smart-Lib in ${jobCode}`,
    },
  });
  assert.equal(payRes.status, 201);
  const originalPaymentRef = payRes.body.paymentRef;
  ctx.mockBe1.state.jobs.get(jobId).payment_ref = originalPaymentRef;

  // 3. Bạn đọc đổi sang VIETQR qua POST /payments/:ref/retry -> giữ nguyên be1PaymentRef
  const retryRes = await ctx.requestJson(`/payments/${originalPaymentRef}/retry`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${studentTok}`,
      'idempotency-key': `${jobId}:retry:vietqr`,
    },
    body: { provider: 'VIETQR' },
  });
  assert.equal(retryRes.status, 201);
  assert.equal(retryRes.body.be1PaymentRef, originalPaymentRef);
  const retryPaymentRef = retryRes.body.paymentRef;

  // 4. Webhook VietQR -> BE 2 ghi ledger & gọi SQ-05 BE 1 với originalPaymentRef -> BE 1 chuyển HELD
  const whPayload = {
    eventKey: `e2e-vqr-${jobId}`,
    paymentRef: retryPaymentRef,
    status: 'SUCCESS',
    amount: 5000,
  };
  const whSig = ctx.signWebhook('VIETQR', whPayload);
  const whRes = await ctx.requestJson('/payments/webhooks/vietqr', {
    method: 'POST',
    headers: { 'x-signature': whSig },
    body: whPayload,
  });
  assert.equal(whRes.status, 200);
  assert.equal(whRes.body.status, 'SUCCESS');
  assert.equal(whRes.body.be1PaymentRef, originalPaymentRef);
  assert.equal(ctx.mockBe1.state.jobs.get(jobId).status, 'HELD');
  assert.equal(ctx.mockBe1.state.jobs.get(jobId).amount_paid, 5000);

  // 5. Đăng ký Agent & Máy in SLP1.* -> BE 1 tra cứu QR GET /printers/by-qr/:qr
  const printerQr = `SLP1.E2E-${Date.now().toString().slice(-6)}`;
  const regAgent = await ctx.requestJson('/agents/register', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      campusId,
      name: 'E2E Campus Agent',
      version: '2.2.0',
      printers: [
        {
          qrCode: printerQr,
          name: 'Máy E2E Tầng 1',
          status: 'READY',
          supportsColor: false,
          supportsA3: false,
        },
      ],
    },
  });
  assert.equal(regAgent.status, 201);
  const agentId = regAgent.body.agent.id;
  const agentToken = regAgent.body.agentToken;
  const printerId = regAgent.body.printers[0].id;

  const qrLookup = await ctx.requestJson(`/printers/by-qr/${printerQr}`, {
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
  });
  assert.equal(qrLookup.status, 200);
  assert.equal(qrLookup.body.printerId, printerId);
  assert.equal(qrLookup.body.status, 'READY');

  // 6. SQ-04: BE 1 đẩy lệnh in sang BE 2 POST /printers/:printerId/jobs
  const dispatchRes = await ctx.requestJson(`/printers/${printerId}/jobs`, {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `${jobId}:dispatch`,
    },
    body: {
      jobId,
      jobCode,
      downloadUrl: `https://minio.local/jobs/${jobId}.pdf`,
      sheets: 12,
      options: { paper_size: 'A4', color: 'BW', duplex: false },
    },
  });
  assert.equal(dispatchRes.status, 201);
  assert.equal(dispatchRes.body.status, 'QUEUED');

  // 7. Agent heartbeat nhận pendingJobs -> DELIVERED
  const hbRes = await ctx.requestJson(`/agents/${agentId}/heartbeat`, {
    method: 'POST',
    headers: { 'x-agent-token': agentToken },
    body: { version: '2.2.0' },
  });
  assert.equal(hbRes.status, 200);
  assert.equal(hbRes.body.pendingJobs.length, 1);
  assert.equal(hbRes.body.pendingJobs[0].dispatchRef, dispatchRes.body.dispatchRef);

  // 8. Agent gửi sự kiện PROGRESS & JAM -> BE 2 forward snake_case SuKien sang BE 1 -> job thành PARTIAL
  const evRes = await ctx.requestJson(`/agents/${agentId}/events`, {
    method: 'POST',
    headers: { 'x-agent-token': agentToken },
    body: {
      events: [
        {
          eventId: `e2e-rel-${jobId}`,
          jobId,
          printerId,
          eventType: 'RELEASED',
          sheets: 0,
          occurredAt: new Date(Date.now() - 2000).toISOString(),
        },
        {
          eventId: `e2e-jam-${jobId}`,
          jobId,
          printerId,
          eventType: 'JAM',
          sheets: 5,
          detail: 'Kẹt giấy ở tờ 6',
          occurredAt: new Date().toISOString(),
        },
      ],
    },
  });
  assert.equal(evRes.status, 200);
  assert.equal(evRes.body.forwarded, 2);

  const be1JobAfterJam = ctx.mockBe1.state.jobs.get(jobId);
  assert.equal(be1JobAfterJam.status, 'PARTIAL');
  assert.equal(be1JobAfterJam.has_error_log, true);
  be1JobAfterJam.amount_captured = 5000;

  // 9. SQ-07: Thiết lập hạn mức nhỏ cho Thủ thư -> Thủ thư tạo refund 3500đ -> 202 PENDING_APPROVAL
  await ctx.requestJson(`/refund-limits/${librarianId}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { perAction: 2000, perDay: 10000 },
  });

  const refundReq = await ctx.requestJson('/refunds', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${librarianTok}`,
      'idempotency-key': `${jobId}:refund-e2e`,
    },
    body: { jobId, amount: 3500, reason: 'Kẹt giấy 7 tờ chưa in được' },
  });
  assert.equal(refundReq.status, 202);
  assert.equal(refundReq.body.status, 'PENDING_APPROVAL');
  const approvalId = refundReq.body.approval.id;
  const refundId = refundReq.body.refund.id;

  // 10. Admin duyệt đề xuất -> handlerRegistry gọi BE 1 recordPrintJobRefund & ghi sổ cái REFUND_OUTFLOW
  const approveRes = await ctx.requestJson(`/approvals/${approvalId}/decision`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { decision: 'APPROVED', note: 'Xác nhận kẹt giấy từ log máy in' },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.body.status, 'APPROVED');
  assert.equal(approveRes.body.executionStatus, 'SUCCEEDED');

  const refundDetail = await ctx.requestJson(`/refunds/${refundId}`, {
    headers: { authorization: `Bearer ${librarianTok}` },
  });
  assert.equal(refundDetail.status, 200);
  assert.equal(refundDetail.body.status, 'COMPLETED');
  assert.equal(refundDetail.body.amount, 3500);
  assert.ok(refundDetail.body.be1RefundId);

  const be1RefundRecord = ctx.mockBe1.state.recordedRefunds.find((r) => r.job_id === jobId);
  assert.ok(be1RefundRecord);
  assert.equal(be1RefundRecord.idemKey, `approval:${approvalId}`);
  assert.equal(be1RefundRecord.body.approved_by, adminId);

  // 11. UC-48 Closed loop: BE 1 đẩy audit MFA_INVALID -> evaluate -> list -> acknowledge -> resolve
  const suspectId = crypto.randomUUID();
  for (let i = 0; i < 5; i += 1) {
    const aRes = await ctx.requestJson('/audit-logs', {
      method: 'POST',
      headers: {
        'x-service-token': TEST_SERVICE_TOKEN,
        'idempotency-key': `e2e-mfa-${suspectId}-${i}`,
      },
      body: {
        actorId: suspectId,
        action: 'MFA_INVALID',
        targetType: 'USER',
        targetId: suspectId,
        sourceService: 'BE1',
      },
    });
    assert.equal(aRes.status, 201);
  }

  const evalRes = await ctx.requestJson('/alerts/evaluate', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { windowHours: 24 },
  });
  assert.equal(evalRes.status, 200);

  const mfaAlerts = await ctx.requestJson('/alerts?alertType=MFA_BRUTE_FORCE&status=OPEN', {
    headers: { authorization: `Bearer ${adminTok}` },
  });
  assert.equal(mfaAlerts.status, 200);
  const myAlert = mfaAlerts.body.items.find((a) => a.payload?.subject === suspectId);
  assert.ok(myAlert);

  const ack = await ctx.requestJson(`/alerts/${myAlert.id}/acknowledge`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { note: 'Đang khóa tạm tài khoản' },
  });
  assert.equal(ack.status, 200);
  assert.equal(ack.body.status, 'ACKNOWLEDGED');

  const resolved = await ctx.requestJson(`/alerts/${myAlert.id}/resolve`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { resolutionNote: 'Đã xử lý xong' },
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.status, 'RESOLVED');
});
