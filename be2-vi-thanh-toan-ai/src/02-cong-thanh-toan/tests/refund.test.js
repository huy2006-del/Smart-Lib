import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';

import { loadConfig } from '../../core/config.js';
import { AppError } from '../../core/errors.js';
import { createAuthMiddleware } from '../../core/middleware/auth.js';
import { errorHandler } from '../../core/middleware/errorHandler.js';
import { requestIdMiddleware } from '../../core/middleware/requestId.js';
import { getApprovalHandler, listRegisteredApprovalActions } from '../../core/approvals/handlerRegistry.js';
import { createApprovalRoutes } from '../../04-ho-tro-van-hanh/api/approvalRoutes.js';
import { ApprovalRequest } from '../../04-ho-tro-van-hanh/domain/entities/ApprovalRequest.js';
import { createApprovalService } from '../../04-ho-tro-van-hanh/domain/approvalService.js';

import { createModule02Router } from '../api/routes.js';
import { createRefundRoutes } from '../api/refundStubRoutes.js';
import { ledgerRepo, mapLedgerRow } from '../data/ledgerRepo.js';
import { mapRefundLimitRow, refundLimitRepo } from '../data/refundLimitRepo.js';
import { mapPaymentRow, mapRefundRow, refundRepo } from '../data/refundRepo.js';
import {
  createPaymentRefundSchema,
  createRefundSchema,
  listRefundLimitsQuerySchema,
  setRefundLimitSchema,
} from '../domain/refundSchemas.js';
import { createRefundGatewayAdapter } from '../domain/refundGatewayAdapter.js';
import { createRefundService } from '../domain/refundService.js';

const JWT_SECRET = 'refund-unit-test-jwt-secret-key-32ch!';
const SERVICE_TOKEN = 'refund-unit-test-service-token-123';

const LIBRARIAN_ID = '11111111-1111-4111-8111-111111111111';
const ACCOUNTANT_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const READER_ID = '44444444-4444-4444-8444-444444444444';
const JOB_ID = '55555555-5555-4555-8555-555555555555';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';

function signStaffToken({ id, role, mfa = true }) {
  const nowSec = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: id,
      grp: 'STAFF',
      typ: 'access',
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

function createInMemoryEnv({ payments = [], limits = [], be1ClientOverrides = {} } = {}) {
  const refunds = [];
  const approvals = [];
  const ledgerEntries = [];
  const audits = [];
  const idemStore = new Map();
  const limitRows = [...limits];
  const paymentRows = [...payments];

  const approvalRepo = {
    async insert(data) {
      const row = {
        id: crypto.randomUUID(),
        proposer_id: data.proposerId,
        reviewer_id: null,
        action_type: data.actionType,
        target_ref: data.targetRef,
        reason: data.reason,
        amount: data.amount ?? null,
        status: 'PENDING',
        campus_id: data.campusId ?? null,
        payload: data.payload ?? null,
        decision_note: null,
        decided_at: null,
        execution_status: 'NOT_STARTED',
        execution_error: null,
        executed_at: null,
        request_id: data.requestId ?? null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      approvals.push(row);
      return ApprovalRequest.fromRow(row);
    },
    async findById(id) {
      const r = approvals.find((a) => a.id === id);
      return ApprovalRequest.fromRow(r);
    },
    async findByIdForUpdate(id) {
      return this.findById(id);
    },
    async updateDecision(id, { status, reviewerId, note }) {
      const r = approvals.find((a) => a.id === id && a.status === 'PENDING');
      if (!r) return null;
      r.status = status;
      r.reviewer_id = reviewerId;
      r.decision_note = note ?? null;
      r.decided_at = new Date().toISOString();
      return ApprovalRequest.fromRow(r);
    },
    async updateCancelled(id, { note }) {
      const r = approvals.find((a) => a.id === id && a.status === 'PENDING');
      if (!r) return null;
      r.status = 'CANCELLED';
      r.decision_note = note ?? null;
      r.decided_at = new Date().toISOString();
      return ApprovalRequest.fromRow(r);
    },
    async updateExecutionResult(id, { executionStatus, executionError = null }) {
      const r = approvals.find((a) => a.id === id);
      if (!r) return null;
      r.execution_status = executionStatus;
      r.execution_error = executionError;
      if (executionStatus === 'SUCCEEDED' || executionStatus === 'SKIPPED') {
        r.executed_at = new Date().toISOString();
      }
      return ApprovalRequest.fromRow(r);
    },
  };

  const refundRepo = {
    async insert(data) {
      if (data.jobId && ['AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED'].includes(data.status)) {
        const dup = refunds.find(
          (r) => r.jobId === data.jobId && ['AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED'].includes(r.status)
        );
        if (dup) {
          const err = new Error('duplicate key value violates unique constraint "uq_refund_job_active"');
          err.code = '23505';
          throw err;
        }
      }
      const rec = {
        id: data.id || crypto.randomUUID(),
        approvalId: data.approvalId ?? null,
        paymentId: data.paymentId ?? null,
        jobId: data.jobId ?? null,
        fineId: data.fineId ?? null,
        requestedBy: data.requestedBy ?? null,
        approvedBy: data.approvedBy ?? null,
        amount: Number(data.amount),
        freeSheets: Number(data.freeSheets ?? 0),
        status: data.status,
        reason: data.reason,
        idempotencyKey: data.idempotencyKey ?? null,
        providerRefundRef: data.providerRefundRef ?? null,
        be1RefundId: data.be1RefundId ?? null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      refunds.push(rec);
      return { ...rec };
    },
    async findById(id) {
      const r = refunds.find((x) => x.id === id);
      return r ? { ...r } : null;
    },
    async findByApprovalId(approvalId) {
      const r = refunds.find((x) => x.approvalId === approvalId);
      return r ? { ...r } : null;
    },
    async findActiveByJobId(jobId) {
      const r = refunds.find(
        (x) => x.jobId === jobId && ['AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED'].includes(x.status)
      );
      return r ? { ...r } : null;
    },
    async updateCompleted(id, { approvedBy = null, providerRefundRef = null, be1RefundId = null, freeSheets = 0 }) {
      const r = refunds.find((x) => x.id === id);
      if (!r) return null;
      r.status = 'COMPLETED';
      if (approvedBy) r.approvedBy = approvedBy;
      if (providerRefundRef) r.providerRefundRef = providerRefundRef;
      if (be1RefundId) r.be1RefundId = be1RefundId;
      r.freeSheets = Math.max(r.freeSheets, freeSheets);
      r.updatedAt = new Date().toISOString();
      return { ...r };
    },
    async syncRejectedOrCancelledForJob(jobId) {
      const updated = [];
      for (const r of refunds) {
        if (r.jobId === jobId && r.status === 'PENDING' && r.approvalId) {
          const appr = approvals.find((a) => a.id === r.approvalId);
          if (appr && (appr.status === 'REJECTED' || appr.status === 'CANCELLED')) {
            r.status = appr.status;
            r.approvedBy = r.approvedBy || appr.reviewer_id || null;
            updated.push({ ...r });
          }
        }
      }
      return updated;
    },
    async syncByRefundId(id) {
      const r = refunds.find((x) => x.id === id && x.status === 'PENDING' && x.approvalId);
      if (!r) return [];
      const appr = approvals.find((a) => a.id === r.approvalId);
      if (appr && (appr.status === 'REJECTED' || appr.status === 'CANCELLED')) {
        r.status = appr.status;
        r.approvedBy = r.approvedBy || appr.reviewer_id || null;
        return [{ ...r }];
      }
      return [];
    },
    async syncAllPendingRejectedOrCancelled() {
      const updated = [];
      for (const r of refunds) {
        if (r.status === 'PENDING' && r.approvalId) {
          const appr = approvals.find((a) => a.id === r.approvalId);
          if (appr && (appr.status === 'REJECTED' || appr.status === 'CANCELLED')) {
            r.status = appr.status;
            r.approvedBy = r.approvedBy || appr.reviewer_id || null;
            updated.push({ ...r });
          }
        }
      }
      return updated;
    },
    async sumDailyStaffRefunds(staffId) {
      return refunds
        .filter(
          (r) =>
            r.requestedBy === staffId &&
            ['AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED'].includes(r.status)
        )
        .reduce((acc, r) => acc + r.amount, 0);
    },
    async sumActiveOrCompletedByPaymentId(paymentId) {
      return refunds
        .filter(
          (r) =>
            r.paymentId === paymentId &&
            ['AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED'].includes(r.status)
        )
        .reduce((acc, r) => acc + r.amount, 0);
    },
    async findPaymentByRef(ref) {
      const matches = paymentRows.filter(
        (p) => p.id === ref || p.providerRef === ref || p.be1PaymentRef === ref
      );
      matches.sort((a, b) => Number(b.status === 'SUCCESS') - Number(a.status === 'SUCCESS'));
      return matches[0] || null;
    },
    async findPaymentByJobId(jobId) {
      const matches = paymentRows.filter((p) => p.jobId === jobId);
      matches.sort((a, b) => Number(b.status === 'SUCCESS') - Number(a.status === 'SUCCESS'));
      return matches[0] || null;
    },
    async list(filters = {}) {
      let items = [...refunds];
      if (filters.status) items = items.filter((r) => r.status === filters.status);
      if (filters.jobId) items = items.filter((r) => r.jobId === filters.jobId);
      if (filters.paymentId) items = items.filter((r) => r.paymentId === filters.paymentId);
      if (filters.requestedBy) items = items.filter((r) => r.requestedBy === filters.requestedBy);
      return {
        items,
        pagination: { page: 1, pageSize: items.length || 20, total: items.length, totalPages: 1 },
      };
    },
  };

  const refundLimitRepo = {
    async findActiveForStaff(staffId, at = new Date()) {
      const nowMs = new Date(at).getTime();
      const matches = limitRows.filter(
        (l) =>
          l.staffId === staffId &&
          new Date(l.validFrom).getTime() <= nowMs &&
          (!l.validTo || new Date(l.validTo).getTime() > nowMs)
      );
      matches.sort((a, b) => new Date(b.validFrom).getTime() - new Date(a.validFrom).getTime());
      return matches[0] || null;
    },
    async upsertForStaff({ staffId, perAction, perDay, validFrom = new Date(), validTo = null, updatedBy = null }) {
      const eff = new Date(validFrom).toISOString();
      for (const l of limitRows) {
        if (l.staffId === staffId && (!l.validTo || new Date(l.validTo) > new Date(eff))) {
          l.validTo = eff;
        }
      }
      const saved = {
        id: crypto.randomUUID(),
        staffId,
        perAction: Number(perAction),
        perDay: Number(perDay),
        validFrom: eff,
        validTo: validTo ? new Date(validTo).toISOString() : null,
        updatedBy,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      limitRows.push(saved);
      return { ...saved };
    },
    async list({ staffId, activeOnly = false } = {}) {
      const nowMs = Date.now();
      let items = [...limitRows];
      if (staffId) items = items.filter((l) => l.staffId === staffId);
      if (activeOnly) {
        items = items.filter(
          (l) =>
            new Date(l.validFrom).getTime() <= nowMs &&
            (!l.validTo || new Date(l.validTo).getTime() > nowMs)
        );
      }
      return {
        items,
        pagination: { page: 1, pageSize: items.length || 50, total: items.length, totalPages: 1 },
      };
    },
  };

  const ledgerRepo = {
    async recordRefundOutflow({ refundId, paymentId = null, amount, idempotencyKey }) {
      const key = idempotencyKey || `refund-out:${refundId}`;
      const existing = ledgerEntries.find((e) => e.idempotencyKey === key);
      if (existing) return { entry: existing, replayed: true };
      const entry = {
        id: crypto.randomUUID(),
        refundId,
        paymentId,
        idempotencyKey: key,
        amount: Number(amount),
        entryType: 'REFUND_OUTFLOW',
        postedAt: new Date().toISOString(),
      };
      ledgerEntries.push(entry);
      return { entry, replayed: false };
    },
  };

  const auditService = {
    async record(entry) {
      const rec = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...entry };
      audits.push(rec);
      return rec;
    },
  };

  const idempotency = {
    async checkIdempotency(_client, { scope, key, payload }) {
      const reqHash = crypto.createHash('sha256').update(JSON.stringify(payload ?? {})).digest('hex');
      const found = idemStore.get(`${scope}::${key}`);
      if (!found) return { hit: false, requestHash: reqHash };
      if (found.requestHash !== reqHash) {
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
          'Idempotency-Key đã được sử dụng với dữ liệu yêu cầu khác'
        );
      }
      return { hit: true, statusCode: found.statusCode, body: found.body };
    },
    async saveIdempotency(_client, { scope, key, requestHash, statusCode, body }) {
      const mapKey = `${scope}::${key}`;
      if (!idemStore.has(mapKey)) {
        idemStore.set(mapKey, { requestHash, statusCode, body });
      }
    },
  };

  const be1Calls = { checks: [], records: [], callbacks: [] };
  const be1Client = {
    async checkPrintJobRefund(jobId, opts) {
      be1Calls.checks.push({ jobId, opts });
      if (be1ClientOverrides.checkPrintJobRefund) {
        return be1ClientOverrides.checkPrintJobRefund(jobId, opts);
      }
      return {
        job_id: jobId,
        max_amount: 10000,
        amount: opts.amount ?? 10000,
        free_sheets: 0,
        has_error_log: true,
        events: [{ event_type: 'JAM' }],
        reader_30d: { count: 0, total: 0, limit_count: 3, limit_amount: 100000 },
        allowed_for_librarian: true,
        requires_admin: false,
        reasons: [],
      };
    },
    async recordPrintJobRefund(jobId, body, opts) {
      be1Calls.records.push({ jobId, body, opts });
      if (be1ClientOverrides.recordPrintJobRefund) {
        return be1ClientOverrides.recordPrintJobRefund(jobId, body, opts);
      }
      return {
        refund_id: crypto.randomUUID(),
        job_id: jobId,
        amount: body.amount ?? 10000,
        free_sheets: 0,
        transfer_status: 'BY_BE2',
      };
    },
    async postInternalCallback(path, payload, opts) {
      be1Calls.callbacks.push({ path, payload, opts });
      return { ok: true };
    },
  };

  const runInTx = async (fn) => fn({ inMemory: true });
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
    TZ: 'Asia/Ho_Chi_Minh',
  });

  const refundService = createRefundService({
    config,
    be1Client,
    auditService,
    approvalRepo,
    refundRepo,
    refundLimitRepo,
    ledgerRepo,
    refundGatewayAdapter: createRefundGatewayAdapter(),
    runInTx,
    idempotency,
  });

  const approvalService = createApprovalService({
    approvalRepo,
    auditService,
    be1Client,
    runInTx,
    handlerLookup: getApprovalHandler,
  });

  return {
    config,
    refunds,
    approvals,
    ledgerEntries,
    audits,
    limitRows,
    paymentRows,
    be1Calls,
    approvalRepo,
    refundRepo,
    refundLimitRepo,
    ledgerRepo,
    auditService,
    be1Client,
    runInTx,
    refundService,
    approvalService,
  };
}

test('Zod schemas: kiểm tra ràng buộc refundSchemas.js', () => {
  assert.equal(createRefundSchema.safeParse({ jobId: JOB_ID, amount: 0, reason: 'Lỗi giấy' }).success, true);
  assert.equal(createRefundSchema.safeParse({ jobId: JOB_ID, amount: -1, reason: 'Lỗi giấy' }).success, false);
  assert.equal(createRefundSchema.safeParse({ jobId: JOB_ID, reason: 'ab' }).success, false);
  assert.equal(createPaymentRefundSchema.safeParse({ amount: 0, reason: 'test' }).success, false);
  assert.equal(createPaymentRefundSchema.safeParse({ amount: 5000, reason: 'PRINT_ERROR_MANUAL' }).success, true);

  assert.equal(setRefundLimitSchema.safeParse({ perAction: 30000, perDay: 20000 }).success, false);
  assert.equal(
    setRefundLimitSchema.safeParse({
      perAction: 10000,
      perDay: 50000,
      validFrom: '2026-05-02T00:00:00+07:00',
      validTo: '2026-05-01T00:00:00+07:00',
    }).success,
    false
  );
  assert.equal(listRefundLimitsQuerySchema.parse({ activeOnly: 'false' }).activeOnly, false);
  assert.equal(listRefundLimitsQuerySchema.parse({ activeOnly: 'true' }).activeOnly, true);
});

test('UC-33: Thủ thư đủ log lỗi & trong refund_limit -> tự hoàn (AUTO_APPROVED -> COMPLETED) + ghi ledger_entry', async () => {
  const env = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'MOMO', amount: 10000, status: 'SUCCESS' }],
    limits: [
      {
        id: crypto.randomUUID(),
        staffId: LIBRARIAN_ID,
        perAction: 20000,
        perDay: 50000,
        validFrom: '2026-01-01T00:00:00Z',
        validTo: null,
      },
    ],
  });

  const res = await env.refundService.createRefund(
    { jobId: JOB_ID, reason: 'Kẹt giấy ở tờ thứ 2' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' }, idempotencyKey: 'rf-auto-1', requestId: 'req-1' }
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.status, 'COMPLETED');
  assert.equal(res.body.refund.status, 'COMPLETED');
  assert.equal(res.body.refund.amount, 10000);
  assert.equal(res.body.refund.paymentId, PAYMENT_ID);
  assert.ok(res.body.refund.providerRefundRef.startsWith('RF-MOMO-'));
  assert.equal(env.ledgerEntries.length, 1);
  assert.equal(env.ledgerEntries[0].entryType, 'REFUND_OUTFLOW');
  assert.equal(env.ledgerEntries[0].amount, 10000);
  assert.equal(env.be1Calls.records.length, 1);
  assert.equal(env.audits.some((a) => a.action === 'REFUND_CREATED'), true);

  // Replay cùng Idempotency-Key -> trả lại kết quả cũ, không tạo ledger trùng
  const replay = await env.refundService.createRefund(
    { jobId: JOB_ID, reason: 'Kẹt giấy ở tờ thứ 2' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' }, idempotencyKey: 'rf-auto-1', requestId: 'req-1b' }
  );
  assert.equal(replay.replayed, true);
  assert.equal(env.ledgerEntries.length, 1);
});

test('UC-33: Lệnh in 100% free_sheets (amount = 0, không có payment) -> vẫn hoàn free_sheets với payment_id = NULL', async () => {
  const env = createInMemoryEnv({
    be1ClientOverrides: {
      async checkPrintJobRefund(jobId) {
        return {
          job_id: jobId,
          max_amount: 0,
          amount: 0,
          free_sheets: 12,
          has_error_log: true,
          allowed_for_librarian: true,
          requires_admin: false,
          reasons: [],
        };
      },
      async recordPrintJobRefund(jobId) {
        return { refund_id: crypto.randomUUID(), job_id: jobId, amount: 0, free_sheets: 12 };
      },
    },
  });

  const res = await env.refundService.createRefund(
    { jobId: JOB_ID, amount: 0, reason: 'Hoàn 12 tờ miễn phí do kẹt giấy' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' }, requestId: 'req-free-0' }
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.refund.paymentId, null);
  assert.equal(res.body.refund.amount, 0);
  assert.equal(res.body.refund.freeSheets, 12);
  assert.equal(env.ledgerEntries.length, 0);
  assert.equal(env.be1Calls.records.length, 1);
});

test('UC-33 + BR-17: Vượt refund_limit nội bộ -> 202 PENDING_APPROVAL (REFUND_OVER_LIMIT), kể cả khi caller là ADMIN có hạn mức', async () => {
  const env = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'VIETQR', amount: 40000, status: 'SUCCESS' }],
    limits: [
      {
        id: crypto.randomUUID(),
        staffId: ADMIN_ID,
        perAction: 10000,
        perDay: 50000,
        validFrom: '2026-01-01T00:00:00Z',
        validTo: null,
      },
    ],
    be1ClientOverrides: {
      async checkPrintJobRefund(jobId) {
        return {
          job_id: jobId,
          max_amount: 40000,
          amount: 40000,
          free_sheets: 0,
          has_error_log: true,
          allowed_for_librarian: true,
          requires_admin: false,
          reasons: [],
        };
      },
    },
  });

  const res = await env.refundService.createRefund(
    { jobId: JOB_ID, amount: 40000, reason: 'Hoàn tiền vượt hạn mức mỗi lần của Admin' },
    { user: { id: ADMIN_ID, role: 'ADMIN' }, requestId: 'req-admin-limit' }
  );

  assert.equal(res.statusCode, 202);
  assert.equal(res.body.status, 'PENDING_APPROVAL');
  assert.equal(res.body.approval.actionType, 'REFUND_OVER_LIMIT');
  assert.equal(res.body.refund.status, 'PENDING');
  assert.equal(env.be1Calls.records.length, 0);
});

test('B3/B4: BE 1 NEEDS_ADMIN_NO_ERROR_LOG / NEEDS_ADMIN_READER_LIMIT -> tạo approval OTHER + payload.refundActionType, chặn ACCOUNTANT (403) & cho ADMIN duyệt', async () => {
  const env = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'MOMO', amount: 15000, status: 'SUCCESS' }],
    limits: [
      {
        id: crypto.randomUUID(),
        staffId: LIBRARIAN_ID,
        perAction: 50000,
        perDay: 100000,
        validFrom: '2026-01-01T00:00:00Z',
        validTo: null,
      },
    ],
    be1ClientOverrides: {
      async checkPrintJobRefund(jobId) {
        return {
          job_id: jobId,
          max_amount: 15000,
          amount: 15000,
          free_sheets: 2,
          has_error_log: false,
          allowed_for_librarian: false,
          requires_admin: true,
          reasons: ['NEEDS_ADMIN_NO_ERROR_LOG'],
        };
      },
    },
  });

  createRefundRoutes({
    auth: {
      requireServiceToken: (_req, _res, next) => next(),
      requireAuth: (_req, _res, next) => next(),
      requireStaff: (_req, _res, next) => next(),
      requireRoles: () => (_req, _res, next) => next(),
    },
    refundService: env.refundService,
    be1Client: env.be1Client,
  });

  assert.ok(listRegisteredApprovalActions().includes('REFUND_OVER_LIMIT'));
  assert.ok(listRegisteredApprovalActions().includes('REFUND_NO_ERROR_LOG'));
  assert.ok(listRegisteredApprovalActions().includes('REFUND_READER_LIMIT'));
  assert.ok(listRegisteredApprovalActions().includes('OTHER'));

  const res = await env.refundService.createRefund(
    { jobId: JOB_ID, reason: 'Không có log lỗi từ agent' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' }, requestId: 'req-no-log' }
  );

  assert.equal(res.statusCode, 202);
  assert.equal(res.body.approval.actionType, 'OTHER');
  assert.equal(res.body.approval.payload.refundActionType, 'REFUND_NO_ERROR_LOG');

  // ACCOUNTANT bị chặn ngay trước commit bởi ApprovalRequest.js
  await assert.rejects(
    () =>
      env.approvalService.decideProposal(
        res.body.approval.id,
        { decision: 'APPROVED', note: 'Kế toán thử duyệt' },
        { user: { id: ACCOUNTANT_ID, role: 'ACCOUNTANT' }, requestId: 'req-acc' }
      ),
    (err) => err.status === 403 && err.code === 'INSUFFICIENT_APPROVAL_ROLE'
  );

  // ADMIN duyệt -> handlerRegistry chạy executeApprovedRefund -> gọi BE 1 & ghi ledger
  const approved = await env.approvalService.decideProposal(
    res.body.approval.id,
    { decision: 'APPROVED', note: 'Admin xác minh thực tế tại máy' },
    { user: { id: ADMIN_ID, role: 'ADMIN' }, requestId: 'req-adm' }
  );

  assert.equal(approved.status, 'APPROVED');
  assert.equal(approved.executionStatus, 'SUCCEEDED');
  assert.equal(env.refunds[0].status, 'COMPLETED');
  assert.equal(env.refunds[0].approvedBy, ADMIN_ID);
  assert.equal(env.be1Calls.records.length, 1);
  assert.equal(env.be1Calls.records[0].opts.idempotencyKey, `approval:${approved.id}`);
  assert.equal(env.ledgerEntries.length, 1);
});

test('Handler OTHER không can thiệp đề xuất OTHER thông thường không có payload.refundActionType', async () => {
  const env = createInMemoryEnv();
  createRefundRoutes({
    auth: {
      requireServiceToken: (_req, _res, next) => next(),
      requireAuth: (_req, _res, next) => next(),
      requireStaff: (_req, _res, next) => next(),
      requireRoles: () => (_req, _res, next) => next(),
    },
    refundService: env.refundService,
    be1Client: env.be1Client,
  });

  const otherProposal = await env.approvalService.createProposal(
    {
      actionType: 'OTHER',
      targetRef: 'custom:1',
      reason: 'Đề xuất khác không liên quan hoàn tiền',
      payload: { custom: true },
    },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
  );

  const decided = await env.approvalService.decideProposal(
    otherProposal.id,
    { decision: 'APPROVED' },
    { user: { id: ADMIN_ID, role: 'ADMIN' } }
  );

  assert.equal(decided.executionStatus, 'SUCCEEDED');
  assert.equal(env.be1Calls.records.length, 0);
  assert.equal(env.refunds.length, 0);
});

test('SQ-07 trực tiếp từ BE 1 (notifyBe1Refund=true, không có refundId) gọi thẳng be1Client.recordPrintJobRefund mà không chạm DB refund', async () => {
  const env = createInMemoryEnv();
  const brokenRefundService = {
    async executeApprovedRefund() {
      throw new Error('Không được gọi executeApprovedRefund khi notifyBe1Refund=true và không có refundId');
    },
  };

  createRefundRoutes({
    auth: {
      requireServiceToken: (_req, _res, next) => next(),
      requireAuth: (_req, _res, next) => next(),
      requireStaff: (_req, _res, next) => next(),
      requireRoles: () => (_req, _res, next) => next(),
    },
    refundService: brokenRefundService,
    be1Client: env.be1Client,
  });

  // Trường hợp 1: actionType = REFUND_NO_ERROR_LOG (hoặc REFUND_OVER_LIMIT / REFUND_READER_LIMIT)
  const sq07Proposal = await env.approvalService.createProposal(
    {
      actionType: 'REFUND_NO_ERROR_LOG',
      targetRef: `print_job:${JOB_ID}`,
      reason: 'SQ-07 xuất phát từ BE 1 không có dòng refund ở BE 2',
      amount: 18000,
      payload: { jobId: JOB_ID, notifyBe1Refund: true },
    },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
  );

  const decided = await env.approvalService.decideProposal(
    sq07Proposal.id,
    { decision: 'APPROVED' },
    { user: { id: ADMIN_ID, role: 'ADMIN' }, requestId: 'req-sq07-direct' }
  );

  assert.equal(decided.executionStatus, 'SUCCEEDED');
  assert.equal(env.be1Calls.records.length, 1);
  assert.equal(env.be1Calls.records[0].jobId, JOB_ID);
  assert.equal(env.be1Calls.records[0].body.amount, 18000);
  assert.equal(env.be1Calls.records[0].body.requestedBy, LIBRARIAN_ID);
  assert.equal(env.be1Calls.records[0].body.approvedBy, ADMIN_ID);
  assert.equal(env.be1Calls.records[0].opts.idempotencyKey, `approval:${sq07Proposal.id}`);

  // Trường hợp 2: actionType = OTHER với notifyBe1Refund=true và không có refundActionType / refundId
  const sq07OtherProposal = await env.approvalService.createProposal(
    {
      actionType: 'OTHER',
      targetRef: `print_job:${JOB_ID}`,
      reason: 'SQ-07 OTHER xuất phát từ BE 1',
      amount: 12000,
      payload: { jobId: JOB_ID, notifyBe1Refund: true },
    },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
  );

  const decidedOther = await env.approvalService.decideProposal(
    sq07OtherProposal.id,
    { decision: 'APPROVED' },
    { user: { id: ADMIN_ID, role: 'ADMIN' }, requestId: 'req-sq07-other' }
  );

  assert.equal(decidedOther.executionStatus, 'SUCCEEDED');
  assert.equal(env.be1Calls.records.length, 2);
  assert.equal(env.be1Calls.records[1].opts.idempotencyKey, `approval:${sq07OtherProposal.id}`);
});

test('Đồng bộ REJECTED / CANCELLED từ approval_request sang PENDING refund -> cho phép tạo đề xuất mới cho jobId', async () => {
  const env = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'MOMO', amount: 25000, status: 'SUCCESS' }],
    limits: [
      {
        id: crypto.randomUUID(),
        staffId: LIBRARIAN_ID,
        perAction: 10000,
        perDay: 50000,
        validFrom: '2026-01-01T00:00:00Z',
        validTo: null,
      },
    ],
    be1ClientOverrides: {
      async checkPrintJobRefund(jobId) {
        return {
          job_id: jobId,
          max_amount: 25000,
          amount: 25000,
          free_sheets: 0,
          has_error_log: true,
          allowed_for_librarian: true,
          requires_admin: false,
          reasons: [],
        };
      },
    },
  });

  const first = await env.refundService.createRefund(
    { jobId: JOB_ID, amount: 25000, reason: 'Hoàn lần 1 vượt hạn mức' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
  );
  assert.equal(first.statusCode, 202);

  // Khi đang PENDING -> chặn tạo trùng
  await assert.rejects(
    () =>
      env.refundService.createRefund(
        { jobId: JOB_ID, amount: 25000, reason: 'Gửi trùng khi đang chờ' },
        { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
      ),
    (err) => err.status === 409 && err.code === 'REFUND_PENDING_EXISTS'
  );

  // Admin từ chối approval
  await env.approvalService.decideProposal(
    first.body.approval.id,
    { decision: 'REJECTED', note: 'Từ chối vì sai số tiền' },
    { user: { id: ADMIN_ID, role: 'ADMIN' } }
  );

  // GET /refunds/:id tự đồng bộ trạng thái REJECTED
  const synced = await env.refundService.getRefundById(first.body.refund.id);
  assert.equal(synced.status, 'REJECTED');

  // Sau khi bị từ chối -> cho phép gửi lại đề xuất mới (trong hạn mức -> auto-complete)
  const retry = await env.refundService.createRefund(
    { jobId: JOB_ID, amount: 10000, reason: 'Hoàn lại đúng số tiền trong hạn mức' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
  );
  assert.equal(retry.statusCode, 201);
  assert.equal(retry.body.refund.status, 'COMPLETED');
});

test('Chặn SELF_REFUND (cả BE 1 trả 403 hoặc trả 200 reasons=["SELF_REFUND"]) và ghi SELF_REFUND_ATTEMPT', async () => {
  const env = createInMemoryEnv({
    be1ClientOverrides: {
      async checkPrintJobRefund(jobId) {
        return {
          job_id: jobId,
          max_amount: 10000,
          amount: 10000,
          allowed_for_librarian: false,
          requires_admin: false,
          reasons: ['SELF_REFUND'],
        };
      },
    },
  });

  await assert.rejects(
    () =>
      env.refundService.createRefund(
        { jobId: JOB_ID, reason: 'Tự hoàn cho mình' },
        { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
      ),
    (err) => err.status === 403 && err.code === 'SELF_REFUND'
  );
  assert.equal(env.audits[0].action, 'SELF_REFUND_ATTEMPT');

  const env2 = createInMemoryEnv({
    be1ClientOverrides: {
      async checkPrintJobRefund() {
        throw new AppError(403, 'SELF_REFUND', 'Không được tự hoàn tiền cho chính mình');
      },
    },
  });

  await assert.rejects(
    () =>
      env2.refundService.createRefund(
        { jobId: JOB_ID, reason: 'Tự hoàn cho mình (403 BE1)' },
        { user: { id: READER_ID, role: 'LIBRARIAN' } }
      ),
    (err) => err.status === 403 && err.code === 'SELF_REFUND'
  );
  assert.equal(env2.audits[0].action, 'SELF_REFUND_ATTEMPT');
});

test('HTTP Contract end-to-end với Express app: POST /payments/:paymentRef/refunds, /refund-limits, /refunds', async () => {
  const env = createInMemoryEnv({
    payments: [
      {
        id: PAYMENT_ID,
        jobId: JOB_ID,
        provider: 'MOMO',
        providerRef: 'MOMO-REF-001',
        be1PaymentRef: 'BE1-PAY-001',
        amount: 20000,
        status: 'SUCCESS',
      },
    ],
  });

  const auth = createAuthMiddleware({
    jwtSecret: JWT_SECRET,
    serviceToken: SERVICE_TOKEN,
    staffMfaRequired: true,
    staffRefreshTokenTtlHours: 12,
    trustedProxies: ['127.0.0.1/32'],
  });

  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use(
    createModule02Router({
      config: env.config,
      auth,
      be1Client: env.be1Client,
      auditService: env.auditService,
      approvalService: env.approvalService,
      approvalRepo: env.approvalRepo,
      refundRepo: env.refundRepo,
      refundLimitRepo: env.refundLimitRepo,
      ledgerRepo: env.ledgerRepo,
      refundService: env.refundService,
      runInTx: env.runInTx,
    })
  );
  app.use(createApprovalRoutes({ auth, approvalService: env.approvalService }));
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const adminTok = signStaffToken({ id: ADMIN_ID, role: 'ADMIN', mfa: true });
    const librarianTok = signStaffToken({ id: LIBRARIAN_ID, role: 'LIBRARIAN', mfa: true });
    const noMfaTok = signStaffToken({ id: ADMIN_ID, role: 'ADMIN', mfa: false });

    // 1. Thiếu MFA bị chặn 401 MFA_REQUIRED
    const mfaRes = await fetch(`${baseUrl}/refund-limits/me`, {
      headers: { authorization: `Bearer ${noMfaTok}` },
    });
    assert.equal(mfaRes.status, 401);
    assert.equal((await mfaRes.json()).code, 'MFA_REQUIRED');

    // 2. ADMIN thiết lập refund_limit cho LIBRARIAN
    const setLimitRes = await fetch(`${baseUrl}/refund-limits/${LIBRARIAN_ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ perAction: 15000, perDay: 30000 }),
    });
    assert.equal(setLimitRes.status, 200);
    assert.equal((await setLimitRes.json()).perAction, 15000);

    // 3. LIBRARIAN xem hạn mức cá nhân
    const myLimitRes = await fetch(`${baseUrl}/refund-limits/me`, {
      headers: { authorization: `Bearer ${librarianTok}` },
    });
    assert.equal(myLimitRes.status, 200);
    const myLimit = await myLimitRes.json();
    assert.equal(myLimit.configured, true);
    assert.equal(myLimit.limit.perAction, 15000);

    // 4. BE 1 gọi POST /payments/:paymentRef/refunds qua be1_payment_ref (thiếu Idempotency-Key -> 400)
    const missingKeyRes = await fetch(`${baseUrl}/payments/BE1-PAY-001/refunds`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({ amount: 12000, reason: 'PRINT_ERROR_MANUAL' }),
    });
    assert.equal(missingKeyRes.status, 400);
    assert.equal((await missingKeyRes.json()).code, 'IDEMPOTENCY_KEY_REQUIRED');

    // 5. Gọi hợp lệ -> 201 { refundRef }
    const payRefundRes = await fetch(`${baseUrl}/payments/BE1-PAY-001/refunds`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'be1-manual-rf-1',
      },
      body: JSON.stringify({ amount: 12000, reason: 'PRINT_ERROR_MANUAL' }),
    });
    assert.equal(payRefundRes.status, 201);
    const payRefundBody = await payRefundRes.json();
    assert.ok(payRefundBody.refundRef);

    // 6. Replay cùng key -> 200 + Idempotent-Replayed: true
    const replayRes = await fetch(`${baseUrl}/payments/BE1-PAY-001/refunds`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'be1-manual-rf-1',
      },
      body: JSON.stringify({ amount: 12000, reason: 'PRINT_ERROR_MANUAL' }),
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.headers.get('idempotent-replayed'), 'true');

    // 7. Vượt số tiền thanh toán (12000 + 9000 > 20000) -> 422 REFUND_EXCEEDS_PAYMENT
    const exceedRes = await fetch(`${baseUrl}/payments/MOMO-REF-001/refunds`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'be1-manual-rf-2',
      },
      body: JSON.stringify({ amount: 9000, reason: 'PRINT_ERROR_MANUAL' }),
    });
    assert.equal(exceedRes.status, 422);
    assert.equal((await exceedRes.json()).code, 'REFUND_EXCEEDS_PAYMENT');

    // 8. GET /refunds & GET /refunds/:id
    const listRes = await fetch(`${baseUrl}/refunds`, {
      headers: { authorization: `Bearer ${librarianTok}` },
    });
    assert.equal(listRes.status, 200);
    assert.equal((await listRes.json()).items.length, 1);

    const detailRes = await fetch(`${baseUrl}/refunds/${payRefundBody.refundRef}`, {
      headers: { authorization: `Bearer ${librarianTok}` },
    });
    assert.equal(detailRes.status, 200);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Advisory lock pg_advisory_xact_lock được gọi trước checkIdempotency khi dùng client DB thật trên cả createRefund và refundByPaymentRef', async () => {
  const env = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'MOMO', amount: 20000, status: 'SUCCESS' }],
    limits: [
      {
        id: crypto.randomUUID(),
        staffId: LIBRARIAN_ID,
        perAction: 20000,
        perDay: 50000,
        validFrom: '2026-01-01T00:00:00Z',
        validTo: null,
      },
    ],
  });

  const lockCalls = [];
  const idemStore = new Map();
  const fakePgClient = {
    async query(sql, params = []) {
      if (sql.includes('pg_advisory_xact_lock')) {
        lockCalls.push(params[0]);
        return { rowCount: 1, rows: [{}] };
      }
      if (sql.includes('FROM idempotency_record')) {
        const key = `${params[0]}::${params[1]}`;
        const row = idemStore.get(key);
        return row ? { rowCount: 1, rows: [row] } : { rowCount: 0, rows: [] };
      }
      if (sql.includes('INSERT INTO idempotency_record')) {
        const key = `${params[0]}::${params[1]}`;
        if (!idemStore.has(key)) {
          idemStore.set(key, {
            request_hash: params[2],
            status_code: params[3],
            response_body: JSON.parse(params[4]),
          });
        }
        return { rowCount: 1, rows: [] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const serviceWithPgClient = createRefundService({
    config: env.config,
    be1Client: env.be1Client,
    auditService: env.auditService,
    approvalRepo: env.approvalRepo,
    refundRepo: env.refundRepo,
    refundLimitRepo: env.refundLimitRepo,
    ledgerRepo: env.ledgerRepo,
    refundGatewayAdapter: createRefundGatewayAdapter(),
    runInTx: async (fn) => fn(fakePgClient),
  });

  const res1 = await serviceWithPgClient.createRefund(
    { jobId: JOB_ID, amount: 10000, reason: 'Kiểm tra advisory lock' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' }, idempotencyKey: 'lock-rf-1' }
  );
  assert.equal(res1.statusCode, 201);
  assert.ok(lockCalls.includes('POST:/refunds:lock-rf-1'));

  const res2 = await serviceWithPgClient.refundByPaymentRef(
    PAYMENT_ID,
    { amount: 5000, reason: 'PRINT_ERROR_MANUAL' },
    { idempotencyKey: 'lock-pay-rf-1' }
  );
  assert.equal(res2.statusCode, 201);
  assert.ok(lockCalls.includes(`POST:/payments/${PAYMENT_ID}/refunds:lock-pay-rf-1`));
});

test('UC-33: Lệnh in 100% free_sheets (amount = 0) vẫn trả 201 dù nhân sự đã vượt perDay từ các yêu cầu trước', async () => {
  const env = createInMemoryEnv({
    limits: [
      {
        id: crypto.randomUUID(),
        staffId: LIBRARIAN_ID,
        perAction: 10000,
        perDay: 10000,
        validFrom: '2026-01-01T00:00:00Z',
        validTo: null,
      },
    ],
    be1ClientOverrides: {
      async checkPrintJobRefund(jobId) {
        return {
          job_id: jobId,
          max_amount: 0,
          amount: 0,
          free_sheets: 8,
          has_error_log: true,
          allowed_for_librarian: true,
          requires_admin: false,
          reasons: [],
        };
      },
      async recordPrintJobRefund(jobId) {
        return { refund_id: crypto.randomUUID(), job_id: jobId, amount: 0, free_sheets: 8 };
      },
    },
  });

  // Giả lập nhân sự đã tích lũy 15000đ trong ngày (> perDay 10000đ)
  await env.refundRepo.insert({
    jobId: crypto.randomUUID(),
    requestedBy: LIBRARIAN_ID,
    amount: 15000,
    status: 'PENDING',
    reason: 'Yêu cầu trước đã vượt hạn mức ngày',
  });

  const res = await env.refundService.createRefund(
    { jobId: JOB_ID, amount: 0, reason: 'Hoàn 8 tờ miễn phí (0đ)' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.status, 'COMPLETED');
  assert.equal(res.body.refund.amount, 0);
  assert.equal(res.body.refund.freeSheets, 8);
});

test('refundGatewayAdapter: xử lý amount <= 0, VIETQR, và fallback idempotencyKey', async () => {
  const gw = createRefundGatewayAdapter();

  const skipped = await gw.executeRefund({ refundId: 'rf-0', amount: 0, payment: { provider: 'MOMO' } });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.provider, 'MOMO');
  assert.equal(skipped.providerRefundRef, null);

  const skippedNull = await gw.executeRefund({ refundId: 'rf-0b', amount: null });
  assert.equal(skippedNull.skipped, true);
  assert.equal(skippedNull.provider, null);

  const vietqr = await gw.executeRefund({
    refundId: 'rf-vqr-1',
    payment: { provider: 'vietqr' },
    amount: 15000,
    reason: 'Hoàn VietQR',
  });
  assert.equal(vietqr.skipped, false);
  assert.equal(vietqr.provider, 'VIETQR');
  assert.ok(vietqr.providerRefundRef.startsWith('RF-VIETQR-'));

  const noSeed = await gw.executeRefund({ amount: 5000 });
  assert.equal(noSeed.skipped, false);
  assert.equal(noSeed.provider, 'MOMO');
});

test('ledgerRepo: insertEntry, ON CONFLICT re-fetch, findByIdempotencyKey, listByRefundId', async () => {
  assert.equal(mapLedgerRow(null), null);

  const stored = new Map();
  const mockClient = {
    async query(sql, params = []) {
      if (sql.includes('INSERT INTO ledger_entry')) {
        const key = params[2];
        if (stored.has(key)) {
          return { rowCount: 0, rows: [] };
        }
        const row = {
          id: crypto.randomUUID(),
          refund_id: params[0],
          payment_id: params[1],
          idempotency_key: key,
          amount: params[3],
          entry_type: params[4],
          posted_at: new Date().toISOString(),
        };
        stored.set(key, row);
        return { rowCount: 1, rows: [row] };
      }
      if (sql.includes('WHERE idempotency_key = $1')) {
        const row = stored.get(params[0]);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (sql.includes('WHERE refund_id = $1')) {
        const rows = Array.from(stored.values()).filter((r) => r.refund_id === params[0]);
        return { rowCount: rows.length, rows };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const first = await ledgerRepo.recordRefundOutflow(
    { refundId: 'rf-1', paymentId: PAYMENT_ID, amount: 12000 },
    mockClient
  );
  assert.equal(first.replayed, false);
  assert.equal(first.entry.idempotencyKey, 'refund-out:rf-1');

  const dup = await ledgerRepo.recordRefundOutflow(
    { refundId: 'rf-1', paymentId: PAYMENT_ID, amount: 12000 },
    mockClient
  );
  assert.equal(dup.replayed, true);
  assert.equal(dup.entry.id, first.entry.id);

  const found = await ledgerRepo.findByIdempotencyKey('refund-out:rf-1', mockClient);
  assert.equal(found.id, first.entry.id);
  assert.equal(await ledgerRepo.findByIdempotencyKey('missing-key', mockClient), null);

  const byRefund = await ledgerRepo.listByRefundId('rf-1', mockClient);
  assert.equal(byRefund.length, 1);
});

test('Handler OTHER với targetService=BE1 & callbackPath gọi postInternalCallback', async () => {
  const env = createInMemoryEnv();
  createRefundRoutes({
    auth: {
      requireServiceToken: (_req, _res, next) => next(),
      requireAuth: (_req, _res, next) => next(),
      requireStaff: (_req, _res, next) => next(),
      requireRoles: () => (_req, _res, next) => next(),
    },
    refundService: env.refundService,
    be1Client: env.be1Client,
  });

  const cbProposal = await env.approvalService.createProposal(
    {
      actionType: 'OTHER',
      targetRef: 'custom:be1-cb',
      reason: 'Callback BE 1 cho đề xuất OTHER',
      payload: { targetService: 'BE1', callbackPath: '/internal/custom-callback', extra: 1 },
    },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
  );

  const decided = await env.approvalService.decideProposal(
    cbProposal.id,
    { decision: 'APPROVED' },
    { user: { id: ADMIN_ID, role: 'ADMIN' }, requestId: 'req-cb' }
  );

  assert.equal(decided.executionStatus, 'SUCCEEDED');
  assert.equal(env.be1Calls.callbacks.length, 1);
  assert.equal(env.be1Calls.callbacks[0].path, '/internal/custom-callback');
});

test('RefundService các nhánh lỗi & biên: reasons BE1, paymentRef, executeApprovedRefund fallback, refundByPaymentRef 404/409, getRefundById 404', async () => {
  // 1. BE 1 trả reasons: REFUND_ALREADY_DONE, JOB_NOT_FINISHED, REFUND_EXCEEDS_JOB, max_amount check, invalid amount
  for (const [reasonCode, expectedStatus] of [
    ['REFUND_ALREADY_DONE', 409],
    ['JOB_NOT_FINISHED', 422],
    ['REFUND_EXCEEDS_JOB', 422],
  ]) {
    const env = createInMemoryEnv({
      be1ClientOverrides: {
        async checkPrintJobRefund(jobId) {
          return { job_id: jobId, max_amount: 10000, amount: 10000, reasons: [reasonCode] };
        },
      },
    });
    await assert.rejects(
      () =>
        env.refundService.createRefund(
          { jobId: JOB_ID, reason: 'Kiểm tra lý do lỗi BE 1' },
          { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
        ),
      (err) => err.status === expectedStatus && err.code === reasonCode
    );
  }

  const envAmountCheck = createInMemoryEnv({
    be1ClientOverrides: {
      async checkPrintJobRefund(jobId) {
        return { job_id: jobId, max_amount: 5000, amount: 5000, reasons: [] };
      },
    },
  });
  await assert.rejects(
    () =>
      envAmountCheck.refundService.createRefund(
        { jobId: JOB_ID, amount: -10, reason: 'Âm tiền' },
        { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
      ),
    (err) => err.status === 400 && err.code === 'INVALID_REFUND_AMOUNT'
  );
  await assert.rejects(
    () =>
      envAmountCheck.refundService.createRefund(
        { jobId: JOB_ID, amount: 9000, reason: 'Vượt max_amount' },
        { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
      ),
    (err) => err.status === 422 && err.code === 'REFUND_EXCEEDS_JOB'
  );

  // 2. Payment validation branches trong createRefund (paymentRef not found, job mismatch, missing payment, non-SUCCESS, exceeds payment)
  const otherJobId = crypto.randomUUID();
  const envPay = createInMemoryEnv({
    payments: [
      { id: PAYMENT_ID, jobId: otherJobId, provider: 'MOMO', providerRef: 'PAY-OTHER', amount: 10000, status: 'PENDING' },
    ],
  });

  await assert.rejects(
    () =>
      envPay.refundService.createRefund(
        { jobId: JOB_ID, paymentRef: 'MISSING-PAY', reason: 'Thiếu paymentRef' },
        { user: { id: ADMIN_ID, role: 'ADMIN' } }
      ),
    (err) => err.status === 404 && err.code === 'PAYMENT_NOT_FOUND'
  );
  await assert.rejects(
    () =>
      envPay.refundService.createRefund(
        { jobId: JOB_ID, paymentRef: 'PAY-OTHER', reason: 'Sai job' },
        { user: { id: ADMIN_ID, role: 'ADMIN' } }
      ),
    (err) => err.status === 422 && err.code === 'PAYMENT_JOB_MISMATCH'
  );
  await assert.rejects(
    () =>
      envPay.refundService.createRefund(
        { jobId: JOB_ID, reason: 'Chưa có payment cho jobId' },
        { user: { id: ADMIN_ID, role: 'ADMIN' } }
      ),
    (err) => err.status === 404 && err.code === 'PAYMENT_NOT_FOUND'
  );
  await assert.rejects(
    () =>
      envPay.refundService.createRefund(
        { jobId: otherJobId, reason: 'Payment chưa SUCCESS' },
        { user: { id: ADMIN_ID, role: 'ADMIN' } }
      ),
    (err) => err.status === 409 && err.code === 'PAYMENT_NOT_SUCCEEDED'
  );

  // Payment SUCCESS nhưng đã hoàn gần hết -> vượt quá số tiền thanh toán
  const envExceed = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'MOMO', amount: 10000, status: 'SUCCESS' }],
  });
  await envExceed.refundRepo.insert({ paymentId: PAYMENT_ID, amount: 6000, status: 'COMPLETED', reason: 'Partial' });
  await assert.rejects(
    () =>
      envExceed.refundService.createRefund(
        { jobId: JOB_ID, amount: 5000, reason: 'Vượt tổng tiền thanh toán' },
        { user: { id: ADMIN_ID, role: 'ADMIN' } }
      ),
    (err) => err.status === 422 && err.code === 'REFUND_EXCEEDS_PAYMENT'
  );

  // 3. executeApprovedRefund: thiếu jobId -> 400, nhánh !existingRefund (tạo mới từ approval), idempotent đã COMPLETED, và amount=0
  const envExec = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'MOMO', amount: 20000, status: 'SUCCESS' }],
  });
  await assert.rejects(
    () =>
      envExec.refundService.executeApprovedRefund({
        approval: { id: crypto.randomUUID(), targetRef: 'not-a-uuid', reason: 'Thiếu job', proposerId: LIBRARIAN_ID },
        reviewerId: ADMIN_ID,
      }),
    (err) => err.status === 400 && err.code === 'MISSING_JOB_ID'
  );

  const directApprovalId = crypto.randomUUID();
  const insertedFromApproval = await envExec.refundService.executeApprovedRefund({
    approval: {
      id: directApprovalId,
      targetRef: `print_job:${JOB_ID}`,
      reason: 'Duyệt trực tiếp từ approval',
      amount: 0,
      proposerId: LIBRARIAN_ID,
      payload: null,
    },
    reviewerId: ADMIN_ID,
  });
  assert.equal(insertedFromApproval.status, 'COMPLETED');
  assert.equal(insertedFromApproval.amount, 0);

  // Gọi lại lần 2 -> idempotent return ngay
  const replayExec = await envExec.refundService.executeApprovedRefund({
    approval: { id: directApprovalId, targetRef: JOB_ID, reason: 'Replay', amount: 0, proposerId: LIBRARIAN_ID },
    reviewerId: ADMIN_ID,
  });
  assert.equal(replayExec.id, insertedFromApproval.id);

  // 4. refundByPaymentRef: 404 PAYMENT_NOT_FOUND & 409 PAYMENT_NOT_SUCCEEDED & getRefundById 404
  await assert.rejects(
    () =>
      envPay.refundService.refundByPaymentRef(
        'NON-EXISTENT',
        { amount: 5000, reason: 'PRINT_ERROR_MANUAL' },
        { idempotencyKey: 'pay-404' }
      ),
    (err) => err.status === 404 && err.code === 'PAYMENT_NOT_FOUND'
  );
  await assert.rejects(
    () =>
      envPay.refundService.refundByPaymentRef(
        PAYMENT_ID,
        { amount: 5000, reason: 'PRINT_ERROR_MANUAL' },
        { idempotencyKey: 'pay-409' }
      ),
    (err) => err.status === 409 && err.code === 'PAYMENT_NOT_SUCCEEDED'
  );
  await assert.rejects(
    () => envPay.refundService.getRefundById(crypto.randomUUID()),
    (err) => err.status === 404 && err.code === 'REFUND_NOT_FOUND'
  );

  // 5. getMyRefundLimit khi chưa cấu hình -> configured: false, remainingToday: null
  const unconfigured = await envPay.refundService.getMyRefundLimit(LIBRARIAN_ID);
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.remainingToday, null);
});

test('HTTP routes bổ sung: POST /refunds, POST /refund-limits, GET /refund-limits', async () => {
  const env = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'MOMO', amount: 25000, status: 'SUCCESS' }],
  });

  const auth = createAuthMiddleware({
    jwtSecret: JWT_SECRET,
    serviceToken: SERVICE_TOKEN,
    staffMfaRequired: true,
    staffRefreshTokenTtlHours: 12,
    trustedProxies: ['127.0.0.1/32'],
  });

  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use(
    createModule02Router({
      config: env.config,
      auth,
      be1Client: env.be1Client,
      auditService: env.auditService,
      approvalService: env.approvalService,
      approvalRepo: env.approvalRepo,
      refundRepo: env.refundRepo,
      refundLimitRepo: env.refundLimitRepo,
      ledgerRepo: env.ledgerRepo,
      refundService: env.refundService,
      runInTx: env.runInTx,
    })
  );
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const adminTok = signStaffToken({ id: ADMIN_ID, role: 'ADMIN', mfa: true });
    const librarianTok = signStaffToken({ id: LIBRARIAN_ID, role: 'LIBRARIAN', mfa: true });

    // POST /refund-limits (201) & GET /refund-limits
    const createLimitRes = await fetch(`${baseUrl}/refund-limits`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ staffId: LIBRARIAN_ID, perAction: 15000, perDay: 30000 }),
    });
    assert.equal(createLimitRes.status, 201);

    const listLimitRes = await fetch(`${baseUrl}/refund-limits?activeOnly=true`, {
      headers: { authorization: `Bearer ${adminTok}` },
    });
    assert.equal(listLimitRes.status, 200);
    assert.equal((await listLimitRes.json()).items.length, 1);

    // POST /refunds qua HTTP + replay Idempotency-Key
    const rfRes1 = await fetch(`${baseUrl}/refunds`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${librarianTok}`,
        'idempotency-key': 'http-rf-1',
      },
      body: JSON.stringify({ jobId: JOB_ID, amount: 10000, reason: 'Kẹt giấy qua HTTP' }),
    });
    assert.equal(rfRes1.status, 201);

    const rfReplay = await fetch(`${baseUrl}/refunds`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${librarianTok}`,
        'idempotency-key': 'http-rf-1',
      },
      body: JSON.stringify({ jobId: JOB_ID, amount: 10000, reason: 'Kẹt giấy qua HTTP' }),
    });
    assert.equal(rfReplay.status, 200);
    assert.equal(rfReplay.headers.get('idempotent-replayed'), 'true');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('refundRepo & refundLimitRepo & createRefundRoutes default wiring với mock SQL client', async () => {
  assert.equal(mapRefundRow(null), null);
  assert.equal(mapPaymentRow(null), null);
  assert.equal(mapRefundLimitRow(null), null);

  const queries = [];
  const fakeRowRefund = {
    id: crypto.randomUUID(),
    approval_id: null,
    payment_id: PAYMENT_ID,
    job_id: JOB_ID,
    fine_id: null,
    requested_by: LIBRARIAN_ID,
    approved_by: ADMIN_ID,
    amount: '10000',
    free_sheets: 0,
    status: 'COMPLETED',
    reason: 'test',
    idempotency_key: 'k1',
    provider_refund_ref: 'RF-1',
    be1_refund_id: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const fakeLimitRow = {
    id: crypto.randomUUID(),
    staff_id: LIBRARIAN_ID,
    per_action: '10000',
    per_day: '20000',
    valid_from: new Date().toISOString(),
    valid_to: null,
    updated_by: ADMIN_ID,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const fakePayRow = {
    id: PAYMENT_ID,
    job_id: JOB_ID,
    fine_id: null,
    user_id: READER_ID,
    provider: 'MOMO',
    amount: '10000',
    status: 'SUCCESS',
    provider_ref: 'MOMO-1',
    be1_payment_ref: 'BE1-1',
    created_at: new Date().toISOString(),
  };

  const sqlClient = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('COUNT(*)::int AS total')) return { rowCount: 1, rows: [{ total: 1 }] };
      if (sql.includes('AS total')) return { rowCount: 1, rows: [{ total: '10000' }] };
      if (sql.includes('FROM payment')) return { rowCount: 1, rows: [fakePayRow] };
      if (sql.includes('FROM refund_limit') || sql.includes('INTO refund_limit') || sql.includes('UPDATE refund_limit')) {
        return { rowCount: 1, rows: [fakeLimitRow] };
      }
      return { rowCount: 1, rows: [fakeRowRefund] };
    },
  };

  assert.equal((await refundRepo.insert({ id: fakeRowRefund.id, amount: 10000, status: 'PENDING', reason: 'r' }, sqlClient)).id, fakeRowRefund.id);
  assert.equal((await refundRepo.insert({ amount: 10000, status: 'PENDING', reason: 'r2' }, sqlClient)).id, fakeRowRefund.id);
  assert.equal((await refundRepo.findById(fakeRowRefund.id, sqlClient)).id, fakeRowRefund.id);
  assert.equal((await refundRepo.findByApprovalId('a1', sqlClient)).id, fakeRowRefund.id);
  assert.equal((await refundRepo.findByIdempotencyKey('k1', sqlClient)).id, fakeRowRefund.id);
  assert.equal((await refundRepo.findActiveByJobId(JOB_ID, sqlClient)).id, fakeRowRefund.id);
  assert.equal((await refundRepo.updateCompleted(fakeRowRefund.id, {}, sqlClient)).id, fakeRowRefund.id);
  assert.equal((await refundRepo.syncRejectedOrCancelledForJob(JOB_ID, sqlClient)).length, 1);
  assert.equal((await refundRepo.syncByRefundId(fakeRowRefund.id, sqlClient)).length, 1);
  assert.equal((await refundRepo.syncAllPendingRejectedOrCancelled(sqlClient)).length, 1);
  assert.equal(await refundRepo.sumDailyStaffRefunds(LIBRARIAN_ID, 'Asia/Ho_Chi_Minh', sqlClient), 10000);
  assert.equal(await refundRepo.sumActiveOrCompletedByPaymentId(PAYMENT_ID, sqlClient), 10000);
  assert.equal((await refundRepo.findPaymentByRef('BE1-1', sqlClient)).id, PAYMENT_ID);
  assert.equal((await refundRepo.findPaymentByJobId(JOB_ID, sqlClient)).id, PAYMENT_ID);
  assert.equal((await refundRepo.list({ status: 'COMPLETED', jobId: JOB_ID, paymentId: PAYMENT_ID, requestedBy: LIBRARIAN_ID }, sqlClient)).items.length, 1);
  assert.equal((await refundRepo.list({}, sqlClient)).items.length, 1);

  assert.equal((await refundLimitRepo.findActiveForStaff(LIBRARIAN_ID, new Date(), sqlClient)).id, fakeLimitRow.id);
  assert.equal((await refundLimitRepo.upsertForStaff({ staffId: LIBRARIAN_ID, perAction: 10000, perDay: 20000 }, sqlClient)).id, fakeLimitRow.id);
  assert.equal((await refundLimitRepo.list({ staffId: LIBRARIAN_ID, activeOnly: true }, sqlClient)).items.length, 1);
  assert.equal((await refundLimitRepo.list({}, sqlClient)).items.length, 1);

  const defaultRouter = createRefundRoutes({
    config: { TZ: 'Asia/Ho_Chi_Minh' },
    auth: {
      requireServiceToken: (_req, _res, next) => next(),
      requireAuth: (_req, _res, next) => next(),
      requireStaff: (_req, _res, next) => next(),
      requireRoles: () => (_req, _res, next) => next(),
    },
    be1Client: {},
    auditService: {},
  });
  assert.ok(defaultRouter);
  assert.ok(queries.length >= 15);
});

test('Branch coverage: null/empty fallbacks & optional branches trên refundSchemas, ledgerRepo, refundLimitRepo, refundRepo', async () => {
  // 1. refundSchemas: optionalBoolFromQuery các nhánh boolean, empty, invalid & validateLimitRange hợp lệ
  assert.equal(listRefundLimitsQuerySchema.parse({}).activeOnly, undefined);
  assert.equal(listRefundLimitsQuerySchema.parse({ activeOnly: '' }).activeOnly, undefined);
  assert.equal(listRefundLimitsQuerySchema.parse({ activeOnly: true }).activeOnly, true);
  assert.equal(listRefundLimitsQuerySchema.parse({ activeOnly: false }).activeOnly, false);
  assert.equal(listRefundLimitsQuerySchema.parse({ activeOnly: '1' }).activeOnly, true);
  assert.equal(listRefundLimitsQuerySchema.parse({ activeOnly: 'no' }).activeOnly, false);
  assert.equal(listRefundLimitsQuerySchema.safeParse({ activeOnly: 'invalid' }).success, false);
  assert.equal(
    setRefundLimitSchema.safeParse({
      perAction: 10000,
      perDay: 50000,
      validFrom: '2026-05-01T00:00:00+07:00',
      validTo: '2026-05-10T00:00:00+07:00',
    }).success,
    true
  );
  assert.equal(
    setRefundLimitSchema.safeParse({
      perAction: 10000,
      perDay: 50000,
      validTo: '2026-05-10T00:00:00+07:00',
    }).success,
    true
  );

  // 2. ledgerRepo: null columns, explicit idempotencyKey, empty listByRefundId
  const emptySqlClient = {
    async query(sql) {
      if (sql.includes('INSERT INTO ledger_entry')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: 'l-1',
              refund_id: null,
              payment_id: null,
              idempotency_key: 'custom-ledger-k',
              amount: '0',
              entry_type: 'REFUND_OUTFLOW',
              posted_at: '2026-01-01T00:00:00Z',
            },
          ],
        };
      }
      if (sql.includes('COUNT(*)::int AS total')) return { rowCount: 1, rows: [{ total: 0 }] };
      return { rowCount: 0, rows: [] };
    },
  };

  const explicitLedger = await ledgerRepo.recordRefundOutflow(
    { refundId: 'rf-x', amount: 0, idempotencyKey: 'custom-ledger-k' },
    emptySqlClient
  );
  assert.equal(explicitLedger.entry.refundId, null);
  assert.equal(explicitLedger.entry.paymentId, null);
  assert.deepEqual(await ledgerRepo.listByRefundId('rf-missing', emptySqlClient), []);

  // 3. refundLimitRepo: all null optional fields, string validFrom, empty list branches
  const minLimitRow = mapRefundLimitRow({
    id: 'lim-1',
    staff_id: LIBRARIAN_ID,
    per_action: '5000',
    per_day: '10000',
    valid_from: '2026-01-01T00:00:00Z',
  });
  assert.equal(minLimitRow.validTo, null);
  assert.equal(minLimitRow.updatedBy, null);
  assert.equal(minLimitRow.createdAt, null);
  assert.equal(minLimitRow.updatedAt, null);

  assert.equal(await refundLimitRepo.findActiveForStaff(LIBRARIAN_ID, undefined, emptySqlClient), null);
  const emptyLimits = await refundLimitRepo.list(undefined, emptySqlClient);
  assert.equal(emptyLimits.items.length, 0);
  assert.equal(emptyLimits.pagination.totalPages, 1);

  const limitWriteClient = {
    async query() {
      return {
        rowCount: 1,
        rows: [
          {
            id: 'lim-2',
            staff_id: LIBRARIAN_ID,
            per_action: '5000',
            per_day: '10000',
            valid_from: '2026-02-01T00:00:00Z',
            valid_to: '2026-03-01T00:00:00Z',
            updated_by: ADMIN_ID,
            created_at: '2026-02-01T00:00:00Z',
            updated_at: '2026-02-01T00:00:00Z',
          },
        ],
      };
    },
  };
  const upsertedStr = await refundLimitRepo.upsertForStaff(
    {
      staffId: LIBRARIAN_ID,
      perAction: 5000,
      perDay: 10000,
      validFrom: '2026-02-01T00:00:00Z',
      validTo: '2026-03-01T00:00:00Z',
      updatedBy: ADMIN_ID,
    },
    limitWriteClient
  );
  assert.equal(upsertedStr.validTo, '2026-03-01T00:00:00Z');
  assert.equal((await refundLimitRepo.list({ staffId: LIBRARIAN_ID }, limitWriteClient)).items.length, 1);
  assert.equal((await refundLimitRepo.list({ activeOnly: true }, limitWriteClient)).items.length, 1);

  // 4. refundRepo: minimal row mapping, null lookups, empty sums, empty list, full updateCompleted
  const minRefund = mapRefundRow({
    id: 'rf-min',
    amount: '1000',
    status: 'PENDING',
    reason: 'min',
    created_at: '2026-01-01T00:00:00Z',
  });
  assert.equal(minRefund.approvalId, null);
  assert.equal(minRefund.freeSheets, 0);
  assert.equal(minRefund.updatedAt, null);

  const minPay = mapPaymentRow({
    id: 'pay-min',
    provider: 'MOMO',
    amount: '1000',
    status: 'SUCCESS',
    created_at: '2026-01-01T00:00:00Z',
  });
  assert.equal(minPay.jobId, null);
  assert.equal(minPay.be1PaymentRef, null);

  assert.equal(await refundRepo.findById('missing', emptySqlClient), null);
  assert.equal(await refundRepo.findByApprovalId('missing', emptySqlClient), null);
  assert.equal(await refundRepo.findByIdempotencyKey('missing', emptySqlClient), null);
  assert.equal(await refundRepo.findActiveByJobId(JOB_ID, emptySqlClient), null);
  assert.equal(await refundRepo.findPaymentByRef('missing', emptySqlClient), null);
  assert.equal(await refundRepo.findPaymentByJobId(JOB_ID, emptySqlClient), null);
  assert.equal(await refundRepo.sumDailyStaffRefunds(LIBRARIAN_ID, undefined, emptySqlClient), 0);
  assert.equal(await refundRepo.sumActiveOrCompletedByPaymentId(PAYMENT_ID, emptySqlClient), 0);

  const emptyRefundsList = await refundRepo.list(undefined, emptySqlClient);
  assert.equal(emptyRefundsList.items.length, 0);
  assert.equal(emptyRefundsList.pagination.totalPages, 1);

  const refundWriteClient = {
    async query() {
      return {
        rowCount: 1,
        rows: [
          {
            id: 'rf-full',
            approval_id: 'a1',
            payment_id: PAYMENT_ID,
            job_id: JOB_ID,
            fine_id: null,
            requested_by: LIBRARIAN_ID,
            approved_by: ADMIN_ID,
            amount: '10000',
            free_sheets: 3,
            status: 'COMPLETED',
            reason: 'full',
            idempotency_key: 'k',
            provider_refund_ref: 'RF-1',
            be1_refund_id: 'be1-1',
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
        ],
      };
    },
  };
  const updatedFull = await refundRepo.updateCompleted(
    'rf-full',
    { approvedBy: ADMIN_ID, providerRefundRef: 'RF-1', be1RefundId: 'be1-1', freeSheets: 3 },
    refundWriteClient
  );
  assert.equal(updatedFull.freeSheets, 3);
  assert.equal((await refundRepo.list({ status: 'COMPLETED' }, refundWriteClient)).items.length, 1);
  assert.equal((await refundRepo.list({ jobId: JOB_ID }, refundWriteClient)).items.length, 1);
  assert.equal((await refundRepo.list({ paymentId: PAYMENT_ID }, refundWriteClient)).items.length, 1);
  assert.equal((await refundRepo.list({ requestedBy: LIBRARIAN_ID }, refundWriteClient)).items.length, 1);

  // 5. refundService extra branches: activeExisting COMPLETED in preCheck, paymentRef match success, PENDING_APPROVAL with idempotencyKey
  const envExtra = createInMemoryEnv({
    payments: [{ id: PAYMENT_ID, jobId: JOB_ID, provider: 'MOMO', be1PaymentRef: 'BE1-EX-1', amount: 30000, status: 'SUCCESS' }],
    limits: [
      {
        id: crypto.randomUUID(),
        staffId: LIBRARIAN_ID,
        perAction: 10000,
        perDay: 50000,
        validFrom: '2026-01-01T00:00:00Z',
        validTo: null,
      },
    ],
    be1ClientOverrides: {
      async checkPrintJobRefund(jobId) {
        return {
          job_id: jobId,
          max_amount: 30000,
          amount: 30000,
          free_sheets: 0,
          has_error_log: true,
          allowed_for_librarian: true,
          requires_admin: false,
          reasons: [],
        };
      },
    },
  });

  // PENDING_APPROVAL với paymentRef + idempotencyKey
  const pendIdem = await envExtra.refundService.createRefund(
    { jobId: JOB_ID, amount: 25000, paymentRef: 'BE1-EX-1', reason: 'Vượt hạn mức có idempotencyKey' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' }, idempotencyKey: 'pend-idem-1' }
  );
  assert.equal(pendIdem.statusCode, 202);

  // Replay PENDING_APPROVAL
  const pendReplay = await envExtra.refundService.createRefund(
    { jobId: JOB_ID, amount: 25000, paymentRef: 'BE1-EX-1', reason: 'Vượt hạn mức có idempotencyKey' },
    { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' }, idempotencyKey: 'pend-idem-1' }
  );
  assert.equal(pendReplay.replayed, true);
  assert.equal(pendReplay.statusCode, 202);

  // Job đã COMPLETED -> preCheck chặn 409 REFUND_ALREADY_DONE
  const completedJobId = crypto.randomUUID();
  await envExtra.refundRepo.insert({ jobId: completedJobId, amount: 5000, status: 'COMPLETED', reason: 'done' });
  await assert.rejects(
    () =>
      envExtra.refundService.createRefund(
        { jobId: completedJobId, reason: 'Thử hoàn lại lệnh đã COMPLETED' },
        { user: { id: LIBRARIAN_ID, role: 'LIBRARIAN' } }
      ),
    (err) => err.status === 409 && err.code === 'REFUND_ALREADY_DONE'
  );
});
