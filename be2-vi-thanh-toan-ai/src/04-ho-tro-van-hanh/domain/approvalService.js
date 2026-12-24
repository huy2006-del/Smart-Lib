import { AppError } from '../../core/errors.js';
import { getApprovalHandler } from '../../core/approvals/handlerRegistry.js';
import { FINANCIAL_ACTION_TYPES } from './approvalSchemas.js';
import { ApprovalRequest } from './entities/ApprovalRequest.js';

export function canRoleDecideAction(role, actionType) {
  return ApprovalRequest.canRoleDecideAction(role, actionType);
}

/**
 * Service `ApprovalService` (UC-34, UC-43, AD-34, AD-43, SQ-07, CL-2.5b).
 */
export class ApprovalService {
  constructor({ approvalRepo, auditService, be1Client, runInTx, handlerLookup = getApprovalHandler }) {
    this.approvalRepo = approvalRepo;
    this.auditService = auditService;
    this.be1Client = be1Client;
    this.runInTx = runInTx;
    this.handlerLookup = handlerLookup;
  }

  /**
   * UC-34 / AD-34: Tạo đề xuất cần duyệt kèm ghi audit log trong cùng 1 transaction.
   */
  async createProposal(input, { user, isInternalService = false, requestId = null, ip = null }) {
    const proposerId = isInternalService ? input.proposerId : user?.id;
    if (!proposerId) {
      throw new AppError(400, 'PROPOSER_ID_REQUIRED', 'Thiếu định danh người đề xuất (proposerId)');
    }

    if (!isInternalService && user?.role === 'LIBRARIAN') {
      const campusScope = user.campusIds || [];
      if (input.campusId && campusScope.length > 0 && !campusScope.includes(input.campusId)) {
        throw new AppError(403, 'CAMPUS_SCOPE_VIOLATION', 'Thủ thư không được tạo đề xuất cho cơ sở khác');
      }
    }

    if (FINANCIAL_ACTION_TYPES.includes(input.actionType) && (input.amount === null || input.amount === undefined)) {
      throw new AppError(400, 'AMOUNT_REQUIRED', `Loại đề xuất ${input.actionType} bắt buộc có số tiền (amount)`);
    }

    return this.runInTx(async (client) => {
      const created = await this.approvalRepo.insert(
        {
          proposerId,
          actionType: input.actionType,
          targetRef: input.targetRef,
          reason: input.reason,
          amount: input.amount ?? null,
          campusId: input.campusId ?? null,
          payload: input.payload ?? null,
          requestId,
        },
        client
      );

      await this.auditService.record(
        {
          staffId: proposerId,
          approvalId: created.id,
          action: 'APPROVAL_CREATED',
          targetRef: created.targetRef,
          targetType: 'approval_request',
          targetId: created.id,
          after: {
            actionType: created.actionType,
            amount: created.amount,
            status: created.status,
            reason: created.reason,
          },
          ip,
          sourceService: isInternalService ? 'BE1' : 'BE2',
        },
        { requestId, client }
      );

      return created;
    });
  }

  async listProposals(query, { user }) {
    const filters = { ...query };
    if (user.role === 'LIBRARIAN') {
      filters.restrictToProposerId = user.id;
    }
    return this.approvalRepo.list(filters);
  }

  async getProposal(id, { user, isInternalService = false }) {
    const item = await this.approvalRepo.findById(id);
    if (!item) {
      throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Không tìm thấy yêu cầu phê duyệt');
    }
    if (!isInternalService && user.role === 'LIBRARIAN' && item.proposerId !== user.id) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn chỉ được xem đề xuất của chính mình');
    }
    return item;
  }

  /**
   * Thực thi hành động sau khi đề xuất đã APPROVED (SQ-07 & FR-43.2).
   * Thứ tự ưu tiên:
   *  1) Handler nội bộ do TV2/TV3/TV4 đăng ký trong handlerRegistry.js
   *  2) Luồng SQ-07 chuẩn sang BE 1 (nếu payload.notifyBe1Refund === true & có payload.jobId)
   *  3) Callback tùy biến sang BE 1 (nếu payload.targetService === 'BE1' & payload.callbackPath bắt đầu bằng /internal/)
   */
  async _executeApprovedCallback(approval, { reviewerId, requestId = null, ip = null }) {
    const localHandler = this.handlerLookup(approval.actionType);
    const isSq07RefundToBe1 =
      !localHandler &&
      Boolean(approval.payload?.notifyBe1Refund) &&
      Boolean(approval.payload?.jobId) &&
      approval.actionType.startsWith('REFUND_');
    const callbackPath =
      !localHandler && !isSq07RefundToBe1 && approval.payload?.targetService === 'BE1'
        ? approval.payload?.callbackPath
        : null;

    if (!localHandler && !isSq07RefundToBe1 && !callbackPath) {
      return this.approvalRepo.updateExecutionResult(approval.id, { executionStatus: 'SKIPPED' });
    }

    try {
      if (localHandler) {
        await localHandler({ approval, reviewerId, requestId });
      } else if (isSq07RefundToBe1) {
        await this.be1Client.recordPrintJobRefund(
          approval.payload.jobId,
          {
            amount: approval.amount,
            reason: approval.reason,
            requestedBy: approval.proposerId,
            approvedBy: reviewerId,
          },
          { idempotencyKey: `approval:${approval.id}`, requestId }
        );
      } else if (callbackPath) {
        await this.be1Client.postInternalCallback(
          callbackPath,
          {
            approvalId: approval.id,
            actionType: approval.actionType,
            targetRef: approval.targetRef,
            amount: approval.amount,
            proposerId: approval.proposerId,
            reviewerId,
            payload: approval.payload,
          },
          { idempotencyKey: `approval:${approval.id}`, requestId }
        );
      }

      const updated = await this.approvalRepo.updateExecutionResult(approval.id, {
        executionStatus: 'SUCCEEDED',
      });

      await this.auditService.record(
        {
          staffId: reviewerId,
          approvalId: updated.id,
          action: 'APPROVAL_EXECUTED',
          targetRef: updated.targetRef,
          targetType: 'approval_request',
          targetId: updated.id,
          after: { executionStatus: 'SUCCEEDED' },
          ip,
          sourceService: 'BE2',
        },
        { requestId }
      );
      return updated;
    } catch (execErr) {
      const errMsg = execErr?.message || 'Lỗi thực thi callback không xác định';
      const updated = await this.approvalRepo.updateExecutionResult(approval.id, {
        executionStatus: 'FAILED',
        executionError: errMsg,
      });

      await this.auditService.record(
        {
          staffId: reviewerId,
          approvalId: updated.id,
          action: 'APPROVAL_EXECUTION_FAILED',
          targetRef: updated.targetRef,
          targetType: 'approval_request',
          targetId: updated.id,
          after: { executionStatus: 'FAILED', error: errMsg },
          ip,
          sourceService: 'BE2',
        },
        { requestId }
      );
      return updated;
    }
  }

  /**
   * UC-43 / AD-43 / SQ-07: Phê duyệt hoặc từ chối đề xuất.
   */
  async decideProposal(id, input, { user, isInternalService = false, requestId = null, ip = null }) {
    const reviewerId = isInternalService ? input.reviewerId : user?.id;
    const reviewerRole = isInternalService ? input.reviewerRole : user?.role;

    if (!reviewerId || !reviewerRole) {
      throw new AppError(400, 'REVIEWER_REQUIRED', 'Thiếu thông tin người duyệt (reviewerId / reviewerRole)');
    }

    const txResult = await this.runInTx(async (client) => {
      const existing = await this.approvalRepo.findByIdForUpdate(id, client);
      if (!existing) {
        throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Không tìm thấy yêu cầu phê duyệt');
      }
      existing.assertPending();
      existing.assertRoleCanDecide(reviewerRole);

      if (existing.isSelfReview(reviewerId)) {
        await this.auditService.record(
          {
            staffId: reviewerId,
            approvalId: existing.id,
            action: 'SELF_APPROVAL_ATTEMPT',
            targetRef: existing.targetRef,
            targetType: 'approval_request',
            targetId: existing.id,
            after: { actionType: existing.actionType, attemptedDecision: input.decision },
            ip,
            sourceService: isInternalService ? 'BE1' : 'BE2',
          },
          { requestId, client }
        );
        return { selfApprovalBlocked: true };
      }

      const updated = await this.approvalRepo.updateDecision(
        id,
        { status: input.decision, reviewerId, note: input.note ?? null },
        client
      );

      await this.auditService.record(
        {
          staffId: reviewerId,
          approvalId: updated.id,
          action: input.decision === 'APPROVED' ? 'APPROVAL_APPROVED' : 'APPROVAL_REJECTED',
          targetRef: updated.targetRef,
          targetType: 'approval_request',
          targetId: updated.id,
          before: { status: existing.status },
          after: { status: updated.status, note: updated.decisionNote, amount: updated.amount },
          ip,
          sourceService: isInternalService ? 'BE1' : 'BE2',
        },
        { requestId, client }
      );

      return { selfApprovalBlocked: false, approval: updated };
    });

    if (txResult.selfApprovalBlocked) {
      throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', 'Người đề xuất không được tự phê duyệt yêu cầu của chính mình');
    }

    let approval = txResult.approval;
    if (approval.status === 'APPROVED') {
      approval = await this._executeApprovedCallback(approval, { reviewerId, requestId, ip });
    }
    return approval;
  }

  /**
   * Thử chạy lại callback cho một đề xuất đã APPROVED nhưng trước đó bị FAILED (ví dụ BE 1/MoMo tạm ngắt).
   * An toàn idempotent nhờ tái sử dụng khóa `approval:${id}`.
   */
  async retryExecution(id, { user, requestId = null, ip = null }) {
    const existing = await this.approvalRepo.findById(id);
    if (!existing) {
      throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Không tìm thấy yêu cầu phê duyệt');
    }
    existing.assertCanRetryExecution();
    return this._executeApprovedCallback(existing, {
      reviewerId: existing.reviewerId || user?.id,
      requestId,
      ip,
    });
  }

  async cancelProposal(id, input, { user, requestId = null, ip = null }) {
    return this.runInTx(async (client) => {
      const existing = await this.approvalRepo.findByIdForUpdate(id, client);
      if (!existing) {
        throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Không tìm thấy yêu cầu phê duyệt');
      }
      existing.assertCanCancel(user.id, user.role);

      const updated = await this.approvalRepo.updateCancelled(id, { note: input.note }, client);

      await this.auditService.record(
        {
          staffId: user.id,
          approvalId: updated.id,
          action: 'APPROVAL_CANCELLED',
          targetRef: updated.targetRef,
          targetType: 'approval_request',
          targetId: updated.id,
          before: { status: existing.status },
          after: { status: updated.status, note: updated.decisionNote },
          ip,
          sourceService: 'BE2',
        },
        { requestId, client }
      );

      return updated;
    });
  }
}

export function createApprovalService(deps) {
  return new ApprovalService(deps);
}
