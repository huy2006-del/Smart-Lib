import { AppError } from '../../../core/errors.js';
import { FINANCIAL_ACTION_TYPES } from '../approvalSchemas.js';

/**
 * Domain Entity `ApprovalRequest` (khớp Class Diagram CL-2.5b, ERD 3.5b, AD-34, AD-43, SQ-07).
 * Đóng gói state machine và quy tắc phân quyền duyệt (chống tự duyệt, phân tách vai trò tài chính vs quản trị).
 */
export class ApprovalRequest {
  constructor(props) {
    this.id = props.id;
    this.proposerId = props.proposerId;
    this.reviewerId = props.reviewerId ?? null;
    this.actionType = props.actionType;
    this.targetRef = props.targetRef;
    this.reason = props.reason;
    this.amount = props.amount !== null && props.amount !== undefined ? Number(props.amount) : null;
    this.status = props.status;
    this.campusId = props.campusId ?? null;
    this.payload = props.payload ?? null;
    this.decisionNote = props.decisionNote ?? null;
    this.decidedAt = props.decidedAt ?? null;
    this.executionStatus = props.executionStatus || 'NOT_STARTED';
    this.executionError = props.executionError ?? null;
    this.executedAt = props.executedAt ?? null;
    this.requestId = props.requestId ?? null;
    this.createdAt = props.createdAt ?? null;
    this.updatedAt = props.updatedAt ?? null;
  }

  static fromRow(row) {
    if (!row) return null;
    return new ApprovalRequest({
      id: row.id,
      proposerId: row.proposer_id,
      reviewerId: row.reviewer_id,
      actionType: row.action_type,
      targetRef: row.target_ref,
      reason: row.reason,
      amount: row.amount,
      status: row.status,
      campusId: row.campus_id,
      payload: row.payload,
      decisionNote: row.decision_note,
      decidedAt: row.decided_at,
      executionStatus: row.execution_status,
      executionError: row.execution_error,
      executedAt: row.executed_at,
      requestId: row.request_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  static canRoleDecideAction(role, actionType) {
    const r = String(role || '').toUpperCase();
    if (r === 'ADMIN') return true;
    if (r === 'ACCOUNTANT' && FINANCIAL_ACTION_TYPES.includes(actionType)) return true;
    return false;
  }

  isPending() {
    return this.status === 'PENDING';
  }

  isSelfReview(reviewerId) {
    return this.proposerId === reviewerId;
  }

  assertPending() {
    if (!this.isPending()) {
      throw new AppError(
        409,
        'APPROVAL_ALREADY_DECIDED',
        `Yêu cầu phê duyệt đã được xử lý trước đó (status=${this.status})`
      );
    }
  }

  assertRoleCanDecide(reviewerRole) {
    if (!ApprovalRequest.canRoleDecideAction(reviewerRole, this.actionType)) {
      throw new AppError(
        403,
        'INSUFFICIENT_APPROVAL_ROLE',
        `Vai trò ${reviewerRole} không có quyền duyệt loại ${this.actionType}`
      );
    }
  }

  assertCanCancel(actorId, actorRole) {
    this.assertPending();
    if (String(actorRole).toUpperCase() !== 'ADMIN' && this.proposerId !== actorId) {
      throw new AppError(403, 'FORBIDDEN', 'Chỉ người tạo hoặc quản trị viên mới được hủy đề xuất');
    }
  }

  assertCanRetryExecution() {
    if (this.status !== 'APPROVED') {
      throw new AppError(409, 'APPROVAL_NOT_APPROVED', 'Chỉ được thử chạy lại callback cho đề xuất đã APPROVED');
    }
    if (this.executionStatus === 'SUCCEEDED') {
      throw new AppError(409, 'APPROVAL_ALREADY_EXECUTED', 'Callback của đề xuất này đã thực thi thành công trước đó');
    }
  }

  toJSON() {
    return {
      id: this.id,
      proposerId: this.proposerId,
      reviewerId: this.reviewerId,
      actionType: this.actionType,
      targetRef: this.targetRef,
      reason: this.reason,
      amount: this.amount,
      status: this.status,
      campusId: this.campusId,
      payload: this.payload,
      decisionNote: this.decisionNote,
      decidedAt: this.decidedAt,
      executionStatus: this.executionStatus,
      executionError: this.executionError,
      executedAt: this.executedAt,
      requestId: this.requestId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
