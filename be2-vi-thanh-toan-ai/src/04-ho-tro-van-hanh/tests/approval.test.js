import test from 'node:test';
import assert from 'node:assert/strict';
import { ApprovalRequest } from '../domain/entities/ApprovalRequest.js';
import { canRoleDecideAction, createApprovalService } from '../domain/approvalService.js';

const PROPOSER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const APPROVAL_ID = '33333333-3333-4333-8333-333333333333';
const JOB_ID = '44444444-4444-4444-8444-444444444444';

function createMockEnv(initialData = null) {
  let entity = initialData ? new ApprovalRequest({ executionStatus: 'NOT_STARTED', ...initialData }) : null;
  const audits = [];

  const approvalRepo = {
    async insert(data) {
      entity = new ApprovalRequest({ id: APPROVAL_ID, status: 'PENDING', executionStatus: 'NOT_STARTED', ...data });
      return entity;
    },
    async findById() {
      return entity;
    },
    async findByIdForUpdate() {
      return entity;
    },
    async updateDecision(_id, { status, reviewerId, note }) {
      entity = new ApprovalRequest({ ...entity.toJSON(), status, reviewerId, decisionNote: note });
      return entity;
    },
    async updateCancelled(_id, { note }) {
      entity = new ApprovalRequest({ ...entity.toJSON(), status: 'CANCELLED', decisionNote: note });
      return entity;
    },
    async updateExecutionResult(_id, { executionStatus, executionError = null }) {
      entity = new ApprovalRequest({ ...entity.toJSON(), executionStatus, executionError });
      return entity;
    },
    async list() {
      return { items: entity ? [entity] : [], pagination: { page: 1, pageSize: 20, total: entity ? 1 : 0, totalPages: 1 } };
    },
  };

  const auditService = {
    async record(entry) {
      audits.push(entry);
      return entry;
    },
  };

  const runInTx = async (fn) => fn({});
  return { approvalRepo, auditService, runInTx, audits };
}

test('ApprovalRequest phân quyền duyệt đúng vai trò (CL-2.5b, UC-43)', () => {
  assert.equal(canRoleDecideAction('ACCOUNTANT', 'REFUND_OVER_LIMIT'), true);
  assert.equal(canRoleDecideAction('ACCOUNTANT', 'FINE_WAIVE_LARGE'), false);
  assert.equal(canRoleDecideAction('ADMIN', 'FINE_WAIVE_LARGE'), true);
  assert.equal(canRoleDecideAction('LIBRARIAN', 'REFUND_OVER_LIMIT'), false);
});

test('UC-43 / AD-43: Chặn tự duyệt và vẫn ghi log SELF_APPROVAL_ATTEMPT', async () => {
  const env = createMockEnv({
    id: APPROVAL_ID,
    proposerId: ADMIN_ID,
    actionType: 'REFUND_OVER_LIMIT',
    targetRef: `print_job:${JOB_ID}`,
    reason: 'Hoàn vượt hạn mức',
    amount: 30000,
    status: 'PENDING',
  });

  const service = createApprovalService({ ...env, be1Client: {}, handlerLookup: () => null });

  await assert.rejects(
    () =>
      service.decideProposal(
        APPROVAL_ID,
        { decision: 'APPROVED' },
        { user: { id: ADMIN_ID, role: 'ADMIN' }, requestId: 'req-1' }
      ),
    (err) => err.status === 403 && err.code === 'SELF_APPROVAL_FORBIDDEN'
  );

  assert.equal(env.audits.length, 1);
  assert.equal(env.audits[0].action, 'SELF_APPROVAL_ATTEMPT');
});

test('SQ-07: Duyệt hoàn tiền gọi thẳng BE 1 recordPrintJobRefund khi notifyBe1Refund=true và hỗ trợ retry', async () => {
  const env = createMockEnv({
    id: APPROVAL_ID,
    proposerId: PROPOSER_ID,
    actionType: 'REFUND_NO_ERROR_LOG',
    targetRef: `print_job:${JOB_ID}`,
    reason: 'Kẹt giấy không có log máy in',
    amount: 25000,
    status: 'PENDING',
    payload: { jobId: JOB_ID, notifyBe1Refund: true },
  });

  let attempts = 0;
  let lastCall = null;
  const be1Client = {
    async recordPrintJobRefund(jobId, body, opts) {
      attempts += 1;
      lastCall = { jobId, body, opts };
      if (attempts === 1) throw new Error('BE 1 tạm ngắt');
      return { refund_id: 'rf-be1-1' };
    },
  };

  const service = createApprovalService({ ...env, be1Client, handlerLookup: () => null });

  // Lần 1: Duyệt chốt APPROVED, callback BE 1 lỗi -> executionStatus = FAILED (không rollback quyết định)
  const failed = await service.decideProposal(
    APPROVAL_ID,
    { decision: 'APPROVED', note: 'Xác minh xong' },
    { user: { id: ADMIN_ID, role: 'ADMIN' }, requestId: 'req-sq07-1' }
  );
  assert.equal(failed.status, 'APPROVED');
  assert.equal(failed.executionStatus, 'FAILED');

  // Lần 2: Admin bấm retry-execution -> gọi lại cùng idempotencyKey và thành công
  const retried = await service.retryExecution(APPROVAL_ID, {
    user: { id: ADMIN_ID, role: 'ADMIN' },
    requestId: 'req-sq07-2',
  });
  assert.equal(retried.executionStatus, 'SUCCEEDED');
  assert.equal(lastCall.jobId, JOB_ID);
  assert.equal(lastCall.body.requestedBy, PROPOSER_ID);
  assert.equal(lastCall.body.approvedBy, ADMIN_ID);
  assert.equal(lastCall.opts.idempotencyKey, `approval:${APPROVAL_ID}`);
});

test('SQ-07: Ưu tiên handler cục bộ của TV3 nếu đã đăng ký trong handlerRegistry', async () => {
  const env = createMockEnv({
    id: APPROVAL_ID,
    proposerId: PROPOSER_ID,
    actionType: 'REFUND_OVER_LIMIT',
    targetRef: `print_job:${JOB_ID}`,
    reason: 'Hoàn vượt 20k',
    amount: 50000,
    status: 'PENDING',
    payload: { refundId: 'rf-tv3-01' },
  });

  let handled = null;
  const service = createApprovalService({
    ...env,
    be1Client: {},
    handlerLookup: (type) => (type === 'REFUND_OVER_LIMIT' ? async (ctx) => { handled = ctx; } : null),
  });

  const res = await service.decideProposal(
    APPROVAL_ID,
    { decision: 'APPROVED' },
    { user: { id: ADMIN_ID, role: 'ADMIN' }, requestId: 'req-tv3' }
  );

  assert.equal(res.executionStatus, 'SUCCEEDED');
  assert.equal(handled.approval.payload.refundId, 'rf-tv3-01');
  assert.equal(handled.reviewerId, ADMIN_ID);
});
