import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import pg from 'pg';

import { loadConfig } from '../../core/config.js';
import { initDb, closeDb } from '../../core/db.js';
import { registerApprovalHandler } from '../../core/approvals/handlerRegistry.js';
import { createAppW2 } from '../../app.w2.js';
import { ApprovalRequest } from '../domain/entities/ApprovalRequest.js';
import { alertW2Repo as realAlertW2Repo } from '../data/alertW2Repo.js';
import { createAlertW2Service } from '../domain/alertW2Service.js';
import { createSq07CallbackW2 } from '../domain/sq07CallbackW2.js';

const JWT_SECRET = 'w2-unit-test-jwt-secret-key-32chars!';
const SERVICE_TOKEN = 'w2-unit-test-service-token-12345';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const PROPOSER_ID = '22222222-2222-4222-8222-222222222222';
const LIBRARIAN_ID = '33333333-3333-4333-8333-333333333333';
const JOB_ID_1 = '44444444-4444-4444-8444-444444444401';
const JOB_ID_2 = '44444444-4444-4444-8444-444444444402';
const APPROVAL_ID_1 = '55555555-5555-4555-8555-555555555501';
const APPROVAL_ID_2 = '55555555-5555-4555-8555-555555555502';

function signStaffToken({ id = ADMIN_ID, role = 'ADMIN', mfa = true, typ = 'access' } = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: id,
      grp: 'STAFF',
      typ,
      role,
      cps: [],
      nets: [],
      mfa,
      ver: 1,
      staff_since: nowSec - 60,
    },
    JWT_SECRET
  );
}

function createInMemoryW2Env() {
  const alertsById = new Map();
  const alertIdByDedup = new Map();
  const approvalsById = new Map();
  const audits = [];
  let currentCandidates = [];

  const alertW2Repo = {
    async detectAnomalies() {
      return currentCandidates;
    },
    async upsertAlert(candidate) {
      const existingId = alertIdByDedup.get(candidate.dedupKey);
      const now = new Date().toISOString();
      if (!existingId) {
        const id = crypto.randomUUID();
        const alert = {
          id,
          alertType: candidate.alertType,
          severity: candidate.severity,
          dedupKey: candidate.dedupKey,
          message: candidate.message,
          payload: candidate.payload || {},
          status: 'OPEN',
          acknowledgedBy: null,
          acknowledgedAt: null,
          resolvedBy: null,
          resolvedAt: null,
          resolutionNote: null,
          createdAt: now,
          updatedAt: now,
        };
        alertsById.set(id, alert);
        alertIdByDedup.set(candidate.dedupKey, id);
        return { alert: { ...alert }, inserted: true, reopened: false };
      }

      const prev = alertsById.get(existingId);
      const wasResolved = prev.status === 'RESOLVED';
      const updated = {
        ...prev,
        severity: candidate.severity,
        message: candidate.message,
        payload: candidate.payload || {},
        status: wasResolved ? 'OPEN' : prev.status,
        acknowledgedBy: wasResolved ? null : prev.acknowledgedBy,
        acknowledgedAt: wasResolved ? null : prev.acknowledgedAt,
        resolvedBy: wasResolved ? null : prev.resolvedBy,
        resolvedAt: wasResolved ? null : prev.resolvedAt,
        resolutionNote: wasResolved ? null : prev.resolutionNote,
        updatedAt: now,
      };
      alertsById.set(existingId, updated);
      return { alert: { ...updated }, inserted: false, reopened: wasResolved };
    },
    async findById(id) {
      const a = alertsById.get(id);
      return a ? { ...a } : null;
    },
    async findByIdForUpdate(id) {
      const a = alertsById.get(id);
      return a ? { ...a } : null;
    },
    async list(filters = {}) {
      let rows = Array.from(alertsById.values());
      if (filters.status) rows = rows.filter((r) => r.status === filters.status);
      if (filters.severity) rows = rows.filter((r) => r.severity === filters.severity);
      if (filters.alertType) rows = rows.filter((r) => r.alertType === filters.alertType);
      rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      const page = filters.page || 1;
      const pageSize = filters.pageSize || 20;
      const total = rows.length;
      const start = (page - 1) * pageSize;
      return {
        items: rows.slice(start, start + pageSize).map((r) => ({ ...r })),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize) || 1,
        },
      };
    },
    async markAcknowledged(id, { userId }) {
      const existing = alertsById.get(id);
      if (!existing || existing.status !== 'OPEN') return null;
      const now = new Date().toISOString();
      const updated = {
        ...existing,
        status: 'ACKNOWLEDGED',
        acknowledgedBy: userId,
        acknowledgedAt: now,
        updatedAt: now,
      };
      alertsById.set(id, updated);
      return { ...updated };
    },
    async markResolved(id, { userId, resolutionNote = null }) {
      const existing = alertsById.get(id);
      if (!existing || existing.status === 'RESOLVED') return null;
      const now = new Date().toISOString();
      const updated = {
        ...existing,
        status: 'RESOLVED',
        resolvedBy: userId,
        resolvedAt: now,
        resolutionNote,
        updatedAt: now,
      };
      alertsById.set(id, updated);
      return { ...updated };
    },
    async findFailedApprovedApprovals({ limit = 50, actionType } = {}) {
      let rows = Array.from(approvalsById.values()).filter(
        (a) => a.status === 'APPROVED' && a.executionStatus === 'FAILED'
      );
      if (actionType) {
        rows = rows.filter((a) => a.actionType === actionType);
      }
      return rows.slice(0, limit).map((a) => ({
        id: a.id,
        proposer_id: a.proposerId,
        reviewer_id: a.reviewerId,
        action_type: a.actionType,
        target_ref: a.targetRef,
        execution_error: a.executionError,
        decided_at: a.decidedAt,
        created_at: a.createdAt,
      }));
    },
  };

  const approvalRepo = {
    async insert(data) {
      const id = data.id || crypto.randomUUID();
      const entity = new ApprovalRequest({
        id,
        status: 'PENDING',
        executionStatus: 'NOT_STARTED',
        ...data,
      });
      approvalsById.set(id, entity);
      return entity;
    },
    async findById(id) {
      return approvalsById.get(id) || null;
    },
    async findByIdForUpdate(id) {
      return approvalsById.get(id) || null;
    },
    async updateDecision(id, { status, reviewerId, note }) {
      const cur = approvalsById.get(id);
      const updated = new ApprovalRequest({
        ...cur.toJSON(),
        status,
        reviewerId,
        decisionNote: note,
        decidedAt: new Date().toISOString(),
      });
      approvalsById.set(id, updated);
      return updated;
    },
    async updateCancelled(id, { note }) {
      const cur = approvalsById.get(id);
      const updated = new ApprovalRequest({
        ...cur.toJSON(),
        status: 'CANCELLED',
        decisionNote: note,
      });
      approvalsById.set(id, updated);
      return updated;
    },
    async updateExecutionResult(id, { executionStatus, executionError = null }) {
      const cur = approvalsById.get(id);
      const updated = new ApprovalRequest({
        ...cur.toJSON(),
        executionStatus,
        executionError,
        executedAt: executionStatus === 'SUCCEEDED' ? new Date().toISOString() : cur.executedAt,
      });
      approvalsById.set(id, updated);
      return updated;
    },
    async list() {
      const items = Array.from(approvalsById.values());
      return {
        items,
        pagination: { page: 1, pageSize: 20, total: items.length, totalPages: 1 },
      };
    },
  };

  const auditRepo = {
    async insert(entry) {
      const saved = { ...entry.toJSON(), id: crypto.randomUUID(), createdAt: new Date().toISOString() };
      audits.push(saved);
      return { record: saved, replayed: false };
    },
    async findById(id) {
      return audits.find((a) => a.id === id) || null;
    },
    async list() {
      return { items: audits, pagination: { page: 1, pageSize: 20, total: audits.length, totalPages: 1 } };
    },
    async findAlerts() {
      return [];
    },
  };

  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: 8000,
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/unused',
    JWT_SECRET,
    SERVICE_TOKEN,
    STAFF_MFA_REQUIRED: 'true',
    STAFF_REFRESH_TOKEN_TTL: '12',
    PAYMENT_MODE: 'PER_JOB',
    SCHEDULER_ENABLED: 'false',
    ALERT_REFUND_STAFF_24H_COUNT: '5',
    ALERT_MFA_FAIL_1H_COUNT: '5',
  });

  return {
    config,
    alertW2Repo,
    approvalRepo,
    auditRepo,
    approvalsById,
    alertsById,
    audits,
    runInTx: async (fn) => fn({}),
    setCandidates(list) {
      currentCandidates = list;
    },
  };
}

function buildAllSixAnomalyCandidates() {
  return [
    {
      alertType: 'REFUND_BURST',
      severity: 'HIGH',
      dedupKey: `REFUND_BURST:${LIBRARIAN_ID}:2026-12-27`,
      message: 'Hoàn tiền vượt ngưỡng 24h',
      payload: { staffId: LIBRARIAN_ID, count: 6 },
    },
    {
      alertType: 'SELF_REFUND_ATTEMPT',
      severity: 'HIGH',
      dedupKey: `SELF_REFUND_ATTEMPT:${LIBRARIAN_ID}:2026-12-27T02`,
      message: 'Tự hoàn tiền cho chính mình bị chặn',
      payload: { staffId: LIBRARIAN_ID, targetRef: `print_job:${JOB_ID_1}` },
    },
    {
      alertType: 'SELF_APPROVAL_ATTEMPT',
      severity: 'HIGH',
      dedupKey: `SELF_APPROVAL_ATTEMPT:${PROPOSER_ID}:2026-12-27T02`,
      message: 'Tự duyệt đề xuất của chính mình bị chặn',
      payload: { staffId: PROPOSER_ID, targetRef: `print_job:${JOB_ID_1}` },
    },
    {
      alertType: 'MFA_BRUTE_FORCE',
      severity: 'MEDIUM',
      dedupKey: `MFA_BRUTE_FORCE:${LIBRARIAN_ID}:2026-12-27T02`,
      message: 'Sai TOTP 5 lần trong 1h',
      payload: { subject: LIBRARIAN_ID, count: 5 },
    },
    {
      alertType: 'APPROVAL_EXECUTION_FAILED',
      severity: 'HIGH',
      dedupKey: `APPROVAL_EXECUTION_FAILED:${APPROVAL_ID_1}`,
      message: 'Approval APPROVED nhưng callback thất bại',
      payload: { approvalId: APPROVAL_ID_1 },
    },
    {
      alertType: 'PAYMENT_WEBHOOK_INVALID',
      severity: 'HIGH',
      dedupKey: 'PAYMENT_WEBHOOK_INVALID:pay-123:2026-12-27T02',
      message: 'Chữ ký HMAC webhook MoMo/VietQR không hợp lệ',
      payload: { subject: 'pay-123', count: 2 },
    },
    {
      alertType: 'PRINTER_ERROR_BURST',
      severity: 'MEDIUM',
      dedupKey: 'PRINTER_ERROR_BURST:printer:SLP1.CS1-T1-01:2026-12-27T02',
      message: 'Máy in lỗi liên tiếp / agent offline',
      payload: { kind: 'PRINTER_STATUS_SPIKE', count: 4 },
    },
  ];
}

async function startW2TestServer(extraOverrides = {}) {
  const env = createInMemoryW2Env();
  const be1Calls = [];
  let failBe1Refund = false;

  const be1Client = extraOverrides.be1Client || {
    async recordPrintJobRefund(jobId, body, opts) {
      be1Calls.push({ jobId, body, opts });
      if (failBe1Refund) {
        throw new Error('BE 1 timeout');
      }
      return { refund_id: 'be1-rf-001' };
    },
    async postInternalCallback() {
      return { ok: true };
    },
  };

  const app = createAppW2(env.config, {
    alertW2Repo: env.alertW2Repo,
    approvalRepo: env.approvalRepo,
    auditRepo: env.auditRepo,
    runInTx: env.runInTx,
    be1Client,
    dbHealth: async () => ({ ok: true, latencyMs: 1 }),
    ...extraOverrides,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    env,
    be1Calls,
    setFailBe1Refund(val) {
      failBe1Refund = val;
    },
    close: () => new Promise((r) => server.close(r)),
  };
}

test('createAppW2: ủy quyền sạch sang Week 1 app & phục vụ openapi.w2.json + x-request-id', async () => {
  const srv = await startW2TestServer();
  try {
    const healthRes = await fetch(`${srv.baseUrl}/health`, {
      headers: { 'x-request-id': 'w2-trace-health' },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-request-id'), 'w2-trace-health');
    const healthJson = await healthRes.json();
    assert.equal(healthJson.service, 'smart-lib-be2');

    // CON-03 wallet disabled vẫn hoạt động qua createApp
    const walletRes = await fetch(`${srv.baseUrl}/wallet/holds`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({ userId: ADMIN_ID, amount: 1000 }),
    });
    assert.equal(walletRes.status, 403);
    assert.equal((await walletRes.json()).code, 'WALLET_DISABLED');

    // OpenAPI Week 1 & Week 2 độc lập
    const oa1 = await (await fetch(`${srv.baseUrl}/openapi.json`)).json();
    assert.ok(oa1.paths['/approvals/{id}/retry-execution']);
    const oa2 = await (await fetch(`${srv.baseUrl}/openapi.w2.json`)).json();
    assert.ok(oa2.paths['/alerts/evaluate']);
    assert.ok(oa2.paths['/alerts/{id}/acknowledge']);
    assert.ok(oa2.paths['/alerts/{id}/resolve']);
    assert.ok(oa2.paths['/approvals/retry-failed']);

    // Week 1 POST /approvals không bị double body parse
    const adminToken = signStaffToken({ id: PROPOSER_ID, role: 'LIBRARIAN', mfa: true });
    const createAppRes = await fetch(`${srv.baseUrl}/approvals`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        actionType: 'REFUND_OVER_LIMIT',
        targetRef: `print_job:${JOB_ID_1}`,
        reason: 'Kiểm tra không parse body 2 lần',
        amount: 35000,
      }),
    });
    assert.equal(createAppRes.status, 201);
  } finally {
    await srv.close();
  }
});

test('UC-48 Auth & RBAC: chặn thiếu token, thiếu 2FA, refresh token và non-ADMIN', async () => {
  const srv = await startW2TestServer();
  try {
    const noAuth = await fetch(`${srv.baseUrl}/alerts`);
    assert.equal(noAuth.status, 401);

    const noMfaTok = signStaffToken({ role: 'ADMIN', mfa: false });
    const noMfa = await fetch(`${srv.baseUrl}/alerts`, {
      headers: { authorization: `Bearer ${noMfaTok}` },
    });
    assert.equal(noMfa.status, 401);
    assert.equal((await noMfa.json()).code, 'MFA_REQUIRED');

    const refreshTok = signStaffToken({ role: 'ADMIN', mfa: true, typ: 'refresh' });
    const refRes = await fetch(`${srv.baseUrl}/alerts`, {
      headers: { authorization: `Bearer ${refreshTok}` },
    });
    assert.equal(refRes.status, 401);
    assert.equal((await refRes.json()).code, 'TOKEN_INVALID');

    const libTok = signStaffToken({ id: LIBRARIAN_ID, role: 'LIBRARIAN', mfa: true });
    const libRes = await fetch(`${srv.baseUrl}/alerts`, {
      headers: { authorization: `Bearer ${libTok}` },
    });
    assert.equal(libRes.status, 403);

    const retryLibRes = await fetch(`${srv.baseUrl}/approvals/retry-failed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${libTok}` },
      body: JSON.stringify({}),
    });
    assert.equal(retryLibRes.status, 403);

    // X-Service-Token không được gọi GET /alerts (chỉ ADMIN + 2FA), nhưng được gọi /alerts/evaluate
    const svcGetAlerts = await fetch(`${srv.baseUrl}/alerts`, {
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    assert.equal(svcGetAlerts.status, 401);
  } finally {
    await srv.close();
  }
});

test('UC-48 Lifecycle: evaluate 6 nhóm bất thường, dedup, acknowledge, resolve & mở lại khi tái diễn', async () => {
  const srv = await startW2TestServer();
  const adminTok = signStaffToken({ id: ADMIN_ID, role: 'ADMIN', mfa: true });
  try {
    // 0. Không có bất thường -> trả về rỗng
    const emptyEval = await fetch(`${srv.baseUrl}/alerts/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({ windowHours: 24 }),
    });
    assert.equal(emptyEval.status, 200);
    const emptyBody = await emptyEval.json();
    assert.equal(emptyBody.evaluated, 0);
    assert.equal(emptyBody.created, 0);

    // 1. Có đầy đủ 6 nhóm bất thường -> evaluate tạo 7 alert (gồm cả SELF_REFUND & SELF_APPROVAL)
    srv.env.setCandidates(buildAllSixAnomalyCandidates());
    const eval1 = await fetch(`${srv.baseUrl}/alerts/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ windowHours: 24 }),
    });
    assert.equal(eval1.status, 200);
    const eval1Body = await eval1.json();
    assert.equal(eval1Body.evaluated, 7);
    assert.equal(eval1Body.created, 7);
    assert.equal(eval1Body.reopened, 0);
    assert.equal(eval1Body.updated, 0);

    // 2. Chạy evaluate lần 2 trong cùng time-bucket -> dedup, không tạo trùng
    const eval2 = await fetch(`${srv.baseUrl}/alerts/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({}),
    });
    assert.equal(eval2.status, 200);
    const eval2Body = await eval2.json();
    assert.equal(eval2Body.created, 0);
    assert.equal(eval2Body.updated, 7);

    // 3. GET /alerts lọc theo severity & alertType & phân trang
    const listHigh = await fetch(`${srv.baseUrl}/alerts?severity=HIGH&page=1&pageSize=3`, {
      headers: { authorization: `Bearer ${adminTok}` },
    });
    assert.equal(listHigh.status, 200);
    const listHighBody = await listHigh.json();
    assert.equal(listHighBody.pagination.total, 5);
    assert.equal(listHighBody.items.length, 3);

    const listWebhook = await fetch(`${srv.baseUrl}/alerts?alertType=PAYMENT_WEBHOOK_INVALID`, {
      headers: { authorization: `Bearer ${adminTok}` },
    });
    const webhookAlerts = (await listWebhook.json()).items;
    assert.equal(webhookAlerts.length, 1);
    const targetAlertId = webhookAlerts[0].id;

    // 4. Acknowledge OPEN -> ACKNOWLEDGED + ghi audit_log
    const ackRes = await fetch(`${srv.baseUrl}/alerts/${targetAlertId}/acknowledge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ note: 'Đang kiểm tra IP gửi webhook' }),
    });
    assert.equal(ackRes.status, 200);
    const ackBody = await ackRes.json();
    assert.equal(ackBody.status, 'ACKNOWLEDGED');
    assert.equal(ackBody.acknowledgedBy, ADMIN_ID);
    assert.ok(srv.env.audits.some((a) => a.action === 'SECURITY_ALERT_ACKNOWLEDGED' && a.targetId === targetAlertId));

    // Acknowledge lại -> 409 ALERT_STATUS_CONFLICT
    const ackAgain = await fetch(`${srv.baseUrl}/alerts/${targetAlertId}/acknowledge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({}),
    });
    assert.equal(ackAgain.status, 409);
    assert.equal((await ackAgain.json()).code, 'ALERT_STATUS_CONFLICT');

    // 5. Resolve ACKNOWLEDGED -> RESOLVED + ghi audit_log
    const resRes = await fetch(`${srv.baseUrl}/alerts/${targetAlertId}/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ resolutionNote: 'Đã chặn IP và xoay webhook secret' }),
    });
    assert.equal(resRes.status, 200);
    const resBody = await resRes.json();
    assert.equal(resBody.status, 'RESOLVED');
    assert.equal(resBody.resolvedBy, ADMIN_ID);
    assert.equal(resBody.resolutionNote, 'Đã chặn IP và xoay webhook secret');
    assert.ok(srv.env.audits.some((a) => a.action === 'SECURITY_ALERT_RESOLVED' && a.targetId === targetAlertId));

    // Resolve lại -> 409 ALERT_ALREADY_RESOLVED
    const resAgain = await fetch(`${srv.baseUrl}/alerts/${targetAlertId}/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({}),
    });
    assert.equal(resAgain.status, 409);
    assert.equal((await resAgain.json()).code, 'ALERT_ALREADY_RESOLVED');

    // 6. Sự cố tái diễn sau khi RESOLVED -> evaluate mở lại thành OPEN
    const evalReopen = await fetch(`${srv.baseUrl}/alerts/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({}),
    });
    assert.equal(evalReopen.status, 200);
    const evalReopenBody = await evalReopen.json();
    assert.equal(evalReopenBody.reopened, 1);
    const reopened = evalReopenBody.items.find((a) => a.id === targetAlertId);
    assert.equal(reopened.status, 'OPEN');
    assert.equal(reopened.resolvedAt, null);
    assert.equal(reopened.acknowledgedAt, null);

    // 7. 404 & 400 validation
    const notFound = await fetch(`${srv.baseUrl}/alerts/${crypto.randomUUID()}/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({}),
    });
    assert.equal(notFound.status, 404);
    assert.equal((await notFound.json()).code, 'ALERT_NOT_FOUND');

    const badId = await fetch(`${srv.baseUrl}/alerts/not-a-uuid/acknowledge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({}),
    });
    assert.equal(badId.status, 400);
  } finally {
    await srv.close();
  }
});

test('SQ-07: POST /approvals/retry-failed xử lý đồng nhất cả local handlerRegistry lẫn notifyBe1Refund', async () => {
  const localCalls = [];
  let failLocalHandler = true;
  // Đăng ký handler tạm cho loại thanh toán thủ công (PAYMENT_MANUAL_ADJUSTMENT) để kiểm chứng local handlerRegistry
  registerApprovalHandler('PAYMENT_MANUAL_ADJUSTMENT', async ({ approval, reviewerId, requestId }) => {
    localCalls.push({ approvalId: approval.id, reviewerId, requestId });
    if (failLocalHandler) {
      throw new Error('Local gateway unavailable');
    }
  });

  const srv = await startW2TestServer();
  const adminTok = signStaffToken({ id: ADMIN_ID, role: 'ADMIN', mfa: true });
  try {
    // 0. Chưa có approval FAILED -> trả về 0
    const emptyRetry = await fetch(`${srv.baseUrl}/approvals/retry-failed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({}),
    });
    assert.equal(emptyRetry.status, 200);
    assert.deepEqual(await emptyRetry.json(), {
      scanned: 0,
      retried: 0,
      succeeded: 0,
      failed: 0,
      items: [],
    });

    // 1. Tạo 2 đề xuất APPROVED nhưng callback lần đầu FAILED:
    //    - Đề xuất 1: luồng BE 1 notifyBe1Refund = true
    //    - Đề xuất 2: luồng handlerRegistry cục bộ (PAYMENT_MANUAL_ADJUSTMENT)
    srv.env.approvalsById.set(
      APPROVAL_ID_1,
      new ApprovalRequest({
        id: APPROVAL_ID_1,
        proposerId: PROPOSER_ID,
        reviewerId: ADMIN_ID,
        actionType: 'REFUND_NO_ERROR_LOG',
        targetRef: `print_job:${JOB_ID_1}`,
        reason: 'In lỗi không có log từ BE 1',
        amount: 20000,
        status: 'APPROVED',
        executionStatus: 'FAILED',
        executionError: 'BE 1 timeout',
        payload: { jobId: JOB_ID_1, notifyBe1Refund: true },
      })
    );
    srv.env.approvalsById.set(
      APPROVAL_ID_2,
      new ApprovalRequest({
        id: APPROVAL_ID_2,
        proposerId: PROPOSER_ID,
        reviewerId: ADMIN_ID,
        actionType: 'PAYMENT_MANUAL_ADJUSTMENT',
        targetRef: `payment:${JOB_ID_2}`,
        reason: 'Điều chỉnh giao dịch từ BE 2 handlerRegistry',
        amount: 15000,
        status: 'APPROVED',
        executionStatus: 'FAILED',
        executionError: 'Local gateway unavailable',
        payload: { adjustmentRef: 'adj-01' },
      })
    );

    // 2. Lần retry 1: BE 1 đã sống lại (succeeded), local handler vẫn lỗi (failed) -> 1 succeeded, 1 failed
    srv.setFailBe1Refund(false);
    failLocalHandler = true;
    const retry1 = await fetch(`${srv.baseUrl}/approvals/retry-failed`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'x-request-id': 'sq07-batch-1',
      },
      body: JSON.stringify({ limit: 20 }),
    });
    assert.equal(retry1.status, 200);
    const retry1Body = await retry1.json();
    assert.equal(retry1Body.scanned, 2);
    assert.equal(retry1Body.retried, 2);
    assert.equal(retry1Body.succeeded, 1);
    assert.equal(retry1Body.failed, 1);

    // Kiểm tra khóa idempotencyKey = approval:<id> gửi sang BE 1
    assert.equal(srv.be1Calls.length, 1);
    assert.equal(srv.be1Calls[0].jobId, JOB_ID_1);
    assert.equal(srv.be1Calls[0].opts.idempotencyKey, `approval:${APPROVAL_ID_1}`);
    assert.equal(srv.be1Calls[0].body.requestedBy, PROPOSER_ID);
    assert.equal(srv.be1Calls[0].body.approvedBy, ADMIN_ID);

    // 3. Lần retry 2: local handler đã khôi phục -> chỉ còn APPROVAL_ID_2 cần chạy lại và SUCCEEDED
    failLocalHandler = false;
    const retry2 = await fetch(`${srv.baseUrl}/approvals/retry-failed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({}),
    });
    assert.equal(retry2.status, 200);
    const retry2Body = await retry2.json();
    assert.equal(retry2Body.scanned, 1);
    assert.equal(retry2Body.retried, 1);
    assert.equal(retry2Body.succeeded, 1);
    assert.equal(retry2Body.failed, 0);
    assert.equal(retry2Body.items[0].id, APPROVAL_ID_2);
    assert.equal(retry2Body.items[0].executionStatus, 'SUCCEEDED');
    assert.equal(localCalls.length, 2);
  } finally {
    await srv.close();
  }
});

test('AlertW2Service & Sq07CallbackW2: kiểm tra edge cases trực tiếp', async () => {
  const env = createInMemoryW2Env();
  const auditService = {
    async record(entry) {
      env.audits.push(entry);
      return entry;
    },
  };
  const alertService = createAlertW2Service({
    alertW2Repo: env.alertW2Repo,
    auditService,
    config: env.config,
    runInTx: env.runInTx,
  });

  await assert.rejects(
    () => alertService.acknowledgeAlert(crypto.randomUUID(), {}, { user: null }),
    (err) => err.status === 401 && err.code === 'UNAUTHORIZED'
  );
  await assert.rejects(
    () => alertService.resolveAlert(crypto.randomUUID(), {}, { user: null }),
    (err) => err.status === 401 && err.code === 'UNAUTHORIZED'
  );

  const sq07 = createSq07CallbackW2({
    alertW2Repo: {
      async findFailedApprovedApprovals() {
        return [
          {
            id: APPROVAL_ID_1,
            action_type: 'REFUND_NO_ERROR_LOG',
            target_ref: `print_job:${JOB_ID_1}`,
          },
        ];
      },
    },
    approvalService: {
      async retryExecution() {
        throw new Error('Conflict during concurrent retry');
      },
    },
  });

  const batchErr = await sq07.retryFailedApprovals({}, { user: { id: ADMIN_ID } });
  assert.equal(batchErr.scanned, 1);
  assert.equal(batchErr.failed, 1);
  assert.equal(batchErr.items[0].executionError, 'Conflict during concurrent retry');

  // Kiểm tra các nhánh fallback/default trong Sq07CallbackW2
  const sq07Default = createSq07CallbackW2({
    alertW2Repo: {
      async findFailedApprovedApprovals({ limit, actionType }) {
        assert.equal(limit, 50);
        assert.equal(actionType, undefined);
        return [
          { id: APPROVAL_ID_1, action_type: null, target_ref: null },
          { id: APPROVAL_ID_2, action_type: 'OTHER', target_ref: 'ref-2' },
        ];
      },
    },
    approvalService: {
      async retryExecution(id) {
        if (id === APPROVAL_ID_1) {
          return {
            actionType: 'REFUND_OVER_LIMIT',
            targetRef: 'print_job:1',
            executionStatus: 'SKIPPED',
          };
        }
        throw {};
      },
    },
  });
  const defaultRes = await sq07Default.retryFailedApprovals();
  assert.equal(defaultRes.scanned, 2);
  assert.equal(defaultRes.succeeded, 1);
  assert.equal(defaultRes.failed, 1);
  assert.equal(defaultRes.items[0].actionType, 'REFUND_OVER_LIMIT');
  assert.equal(defaultRes.items[0].targetRef, 'print_job:1');
  assert.equal(defaultRes.items[0].executionError, null);
  assert.equal(defaultRes.items[1].executionError, 'Lỗi khi chạy lại callback SQ-07');

  // Kiểm tra default args của AlertW2Service
  const emptyListRes = await alertService.listAlerts();
  assert.equal(emptyListRes.items.length, 0);
  const defaultEvalRes = await alertService.evaluateAlerts();
  assert.equal(defaultEvalRes.windowHours, 24);
  assert.equal(defaultEvalRes.evaluated, 0);

  await assert.rejects(() => alertService.acknowledgeAlert(crypto.randomUUID()), (e) => e.status === 401);
  await assert.rejects(() => alertService.resolveAlert(crypto.randomUUID()), (e) => e.status === 401);

  // Resolve với `note` fallback và `null` note
  env.setCandidates(buildAllSixAnomalyCandidates().slice(0, 1));
  const evalOne = await alertService.evaluateAlerts();
  const oneId = evalOne.items[0].id;
  const resolvedWithNote = await alertService.resolveAlert(oneId, { note: 'fallback note' }, { user: { id: ADMIN_ID } });
  assert.equal(resolvedWithNote.resolutionNote, 'fallback note');
  env.setCandidates(buildAllSixAnomalyCandidates().slice(0, 1));
  await alertService.evaluateAlerts();
  const resolvedNull = await alertService.resolveAlert(oneId, {}, { user: { id: ADMIN_ID } });
  assert.equal(resolvedNull.resolutionNote, null);
});

test('createAppW2: CORS origin allowed/wildcard/disallowed, OPTIONS /approvals/retry-failed, 404 /alerts/* & default overrides', async () => {
  // 1. Default overrides (không truyền auditService, approvalService, alertW2Service, sq07CallbackW2, auth, be1Client) + CORS wildcard '*'
  const wildcardConfig = loadConfig({
    NODE_ENV: 'test',
    PORT: 8000,
    LOG_LEVEL: 'silent',
    CORS_ORIGINS: '*',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/unused',
    JWT_SECRET,
    SERVICE_TOKEN,
    SCHEDULER_ENABLED: 'false',
  });
  const wildcardApp = createAppW2(wildcardConfig, {
    dbHealth: async () => ({ ok: true }),
  });
  const wildcardSrv = await new Promise((resolve) => {
    const s = wildcardApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const { port } = wildcardSrv.address();
    const optRes = await fetch(`http://127.0.0.1:${port}/approvals/retry-failed`, {
      method: 'OPTIONS',
      headers: { origin: 'https://any-origin.example.com' },
    });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), 'https://any-origin.example.com');

    // Non-POST GET /approvals/retry-failed đi qua baseApp -> 401 UNAUTHORIZED (vì không vào w2ScopeRouter)
    const getRetryRes = await fetch(`http://127.0.0.1:${port}/approvals/retry-failed`);
    assert.equal(getRetryRes.status, 401);

    // Đường dẫn không tồn tại dưới /alerts/* -> w2ScopeRouter notFoundHandler (404)
    const notFoundAlertSub = await fetch(`http://127.0.0.1:${port}/alerts/does/not/exist`);
    assert.equal(notFoundAlertSub.status, 404);
    assert.equal((await notFoundAlertSub.json()).code, 'ROUTE_NOT_FOUND');
  } finally {
    await new Promise((r) => wildcardSrv.close(r));
  }

  // 2. Allowed origin vs disallowed origin
  const srv = await startW2TestServer({ auth: undefined });
  try {
    const allowedRes = await fetch(`${srv.baseUrl}/alerts`, {
      headers: { origin: 'http://localhost' },
    });
    assert.equal(allowedRes.status, 401);
    assert.equal(allowedRes.headers.get('access-control-allow-origin'), 'http://localhost');

    const deniedRes = await fetch(`${srv.baseUrl}/alerts`, {
      headers: { origin: 'https://evil.example.com' },
    });
    assert.equal(deniedRes.status, 401);
    assert.equal(deniedRes.headers.get('access-control-allow-origin'), null);
  } finally {
    await srv.close();
  }
});

test('alertW2Repo: phủ trực tiếp mọi nhánh SQL/mapper với mock client và mock pg.Pool', async (t) => {
  // 1. Mock client cho các hàm nhận client (findById, findByIdForUpdate, upsertAlert, markAcknowledged, markResolved)
  const makeMockClient = (responses) => {
    let idx = 0;
    return {
      async query() {
        const res = responses[idx] ?? { rows: [], rowCount: 0 };
        idx += 1;
        return res;
      },
    };
  };

  const sampleRow = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    alert_type: 'REFUND_BURST',
    severity: 'HIGH',
    dedup_key: 'REFUND_BURST:u1:2026-12-27',
    message: 'Test alert',
    payload: null,
    status: 'OPEN',
    acknowledged_by: null,
    acknowledged_at: null,
    resolved_by: null,
    resolved_at: null,
    resolution_note: null,
    created_at: '2026-12-27T00:00:00Z',
    updated_at: '2026-12-27T00:00:00Z',
  };

  assert.equal(await realAlertW2Repo.findById('id-1', makeMockClient([{ rows: [] }])), null);
  const found = await realAlertW2Repo.findById('id-1', makeMockClient([{ rows: [sampleRow] }]));
  assert.deepEqual(found.payload, {});

  assert.equal(await realAlertW2Repo.findByIdForUpdate('id-1', makeMockClient([{ rows: [] }])), null);
  const locked = await realAlertW2Repo.findByIdForUpdate(
    'id-1',
    makeMockClient([{ rows: [{ ...sampleRow, payload: { count: 5 } }] }])
  );
  assert.equal(locked.payload.count, 5);

  const upsertedInsert = await realAlertW2Repo.upsertAlert(
    { alertType: 'REFUND_BURST', severity: 'HIGH', dedupKey: 'k1', message: 'm1' },
    makeMockClient([{ rows: [] }, { rows: [{ ...sampleRow, was_inserted: true }] }])
  );
  assert.equal(upsertedInsert.inserted, true);
  assert.equal(upsertedInsert.reopened, false);

  const upsertedReopen = await realAlertW2Repo.upsertAlert(
    { alertType: 'REFUND_BURST', severity: 'HIGH', dedupKey: 'k1', message: 'm1', payload: { x: 1 } },
    makeMockClient([{ rows: [{ status: 'RESOLVED' }] }, { rows: [{ ...sampleRow, was_inserted: false }] }])
  );
  assert.equal(upsertedReopen.inserted, false);
  assert.equal(upsertedReopen.reopened, true);

  assert.equal(await realAlertW2Repo.markAcknowledged('id-1', { userId: ADMIN_ID }, makeMockClient([{ rows: [] }])), null);
  const acked = await realAlertW2Repo.markAcknowledged(
    'id-1',
    { userId: ADMIN_ID },
    makeMockClient([{ rows: [{ ...sampleRow, status: 'ACKNOWLEDGED', acknowledged_by: ADMIN_ID }] }])
  );
  assert.equal(acked.status, 'ACKNOWLEDGED');

  assert.equal(await realAlertW2Repo.markResolved('id-1', { userId: ADMIN_ID }, makeMockClient([{ rows: [] }])), null);
  const resolved = await realAlertW2Repo.markResolved(
    'id-1',
    { userId: ADMIN_ID, resolutionNote: 'done' },
    makeMockClient([{ rows: [{ ...sampleRow, status: 'RESOLVED', resolution_note: 'done' }] }])
  );
  assert.equal(resolved.status, 'RESOLVED');

  // 2. Mock pg.Pool.prototype.query cho detectAnomalies, upsertAlert(client=null), findById(client=null), list, findFailedApprovedApprovals
  await closeDb();
  initDb('postgresql://unused:unused@127.0.0.1:5432/unused');
  try {
    let queryHandler = async () => ({ rows: [], rowCount: 0 });
    t.mock.method(pg.Pool.prototype, 'query', (sql, params) => queryHandler(sql, params));

    // a) detectAnomalies() rỗng với default arguments
    const none = await realAlertW2Repo.detectAnomalies({});
    assert.equal(none.length, 0);

    // b) detectAnomalies() đầy đủ cả 7 nguồn (kể cả fallback null target_ref / last_at / last_seen)
    queryHandler = async (sql) => {
      if (sql.includes('REFUND_CREATED')) {
        return { rows: [{ staff_id: LIBRARIAN_ID, count: 6, last_at: null }] };
      }
      if (sql.includes('SELF_REFUND_ATTEMPT')) {
        return {
          rows: [
            {
              action: 'SELF_REFUND_ATTEMPT',
              subject: LIBRARIAN_ID,
              count: 1,
              last_at: '2026-12-27T02:00:00Z',
              staff_id: LIBRARIAN_ID,
              actor_ref: null,
              target_ref: 'print_job:1',
              ip_address: '127.0.0.1',
            },
          ],
        };
      }
      if (sql.includes('MFA_INVALID')) {
        return { rows: [{ subject: LIBRARIAN_ID, count: 5, last_at: '2026-12-27T02:00:00Z' }] };
      }
      if (sql.includes('FROM approval_request')) {
        return {
          rows: [
            {
              id: APPROVAL_ID_1,
              proposer_id: PROPOSER_ID,
              reviewer_id: ADMIN_ID,
              action_type: 'REFUND_NO_ERROR_LOG',
              target_ref: 'print_job:1',
              execution_error: 'timeout',
              decided_at: '2026-12-27T02:00:00Z',
            },
          ],
        };
      }
      if (sql.includes('PAYMENT_WEBHOOK_INVALID')) {
        return {
          rows: [
            {
              subject: 'pay-fallback',
              count: 2,
              last_at: '2026-12-27T02:00:00Z',
              target_ref: null,
              ip_address: '10.0.0.1',
            },
          ],
        };
      }
      if (sql.includes('PRINTER_STATUS_CHANGED')) {
        return {
          rows: [
            {
              subject: 'printer-1',
              count: 3,
              last_at: '2026-12-27T02:00:00Z',
              target_ref: null,
            },
          ],
        };
      }
      if (sql.includes('FROM site_agent')) {
        return {
          rows: [{ id: 'agent-1', campus_id: 'campus-1', version: '1.0.0', last_seen: null }],
        };
      }
      return { rows: [], rowCount: 0 };
    };

    const detected = await realAlertW2Repo.detectAnomalies({
      windowHours: 12,
      refundStaffThreshold: 3,
      mfaFailThreshold: 3,
      printerErrorThreshold: 2,
    });
    assert.equal(detected.length, 7);

    // c) upsertAlert & findById với client = null (dùng getDb())
    queryHandler = async (sql) => {
      if (sql.startsWith('SELECT status FROM security_alert')) return { rows: [{ status: 'OPEN' }] };
      if (sql.startsWith('INSERT INTO security_alert')) return { rows: [{ ...sampleRow, was_inserted: false }] };
      if (sql.startsWith('SELECT * FROM security_alert WHERE id')) return { rows: [sampleRow] };
      return { rows: [] };
    };
    const viaPoolUpsert = await realAlertW2Repo.upsertAlert({
      alertType: 'REFUND_BURST',
      severity: 'HIGH',
      dedupKey: 'k1',
      message: 'm1',
    });
    assert.equal(viaPoolUpsert.inserted, false);
    assert.equal(viaPoolUpsert.reopened, false);
    const viaPoolFind = await realAlertW2Repo.findById(sampleRow.id);
    assert.equal(viaPoolFind.id, sampleRow.id);

    // d) list() với filters rỗng (total = 0 -> totalPages = 1) và đầy đủ filters
    queryHandler = async (sql) => {
      if (sql.includes('COUNT(*)')) return { rows: [{ total: 0 }] };
      return { rows: [] };
    };
    const listEmpty = await realAlertW2Repo.list();
    assert.equal(listEmpty.pagination.totalPages, 1);

    queryHandler = async (sql, params) => {
      if (sql.includes('COUNT(*)')) {
        assert.deepEqual(params, ['OPEN', 'HIGH', 'REFUND_BURST']);
        return { rows: [{ total: 1 }] };
      }
      return { rows: [sampleRow] };
    };
    const listFiltered = await realAlertW2Repo.list({
      status: 'OPEN',
      severity: 'HIGH',
      alertType: 'REFUND_BURST',
      page: 2,
      pageSize: 10,
    });
    assert.equal(listFiltered.items.length, 1);
    assert.equal(listFiltered.pagination.page, 2);

    // e) findFailedApprovedApprovals() rỗng và có actionType
    queryHandler = async (_sql, params) => {
      return { rows: params.length === 2 ? [{ id: APPROVAL_ID_1 }] : [] };
    };
    const failedDefault = await realAlertW2Repo.findFailedApprovedApprovals();
    assert.equal(failedDefault.length, 0);
    const failedFiltered = await realAlertW2Repo.findFailedApprovedApprovals({
      limit: 10,
      actionType: 'REFUND_NO_ERROR_LOG',
    });
    assert.equal(failedFiltered.length, 1);
  } finally {
    await closeDb();
  }
});
