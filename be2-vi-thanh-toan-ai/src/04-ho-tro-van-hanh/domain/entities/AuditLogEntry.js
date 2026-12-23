import { isUuid } from '../../../core/errors.js';

/**
 * Domain Entity `AuditLogEntry` (khớp Class Diagram CL-2.5b & ERD 3.5b — bất biến / append-only).
 */
export class AuditLogEntry {
  constructor(props) {
    this.id = props.id ?? null;
    this.staffId = props.staffId ?? null;
    this.actorRef = props.actorRef ?? null;
    this.approvalId = props.approvalId ?? null;
    this.action = props.action;
    this.targetRef = props.targetRef;
    this.targetType = props.targetType ?? null;
    this.targetId = props.targetId ?? null;
    this.before = props.before ?? null;
    this.after = props.after ?? null;
    this.ip = props.ip ?? null;
    this.requestId = props.requestId ?? null;
    this.idempotencyKey = props.idempotencyKey ?? null;
    this.sourceService = props.sourceService || 'BE2';
    this.createdAt = props.createdAt ?? null;
    Object.freeze(this);
  }

  /**
   * Chuẩn hóa từ cả 2 định dạng:
   *  - BE 1 (`audit.py` / `http.py`): { actorId, action, targetType, targetId, before, after, ip }
   *  - ERD (`ERD 3.5b`): { staffId, approvalId, action, targetRef }
   */
  static fromInput(input, { defaultSource = 'BE2', requestId = null, idempotencyKey = null } = {}) {
    const rawActor = input.staffId ?? input.actorId ?? null;
    const staffId = isUuid(rawActor) ? rawActor : null;
    const actorRef = !staffId && rawActor ? String(rawActor) : null;

    const targetType = input.targetType || null;
    const targetId = input.targetId || null;
    const targetRef =
      input.targetRef ||
      (targetType && targetId ? `${targetType}:${targetId}` : targetType || targetId || 'unknown');

    return new AuditLogEntry({
      staffId,
      actorRef,
      approvalId: input.approvalId || null,
      action: String(input.action).trim(),
      targetRef,
      targetType,
      targetId,
      before: input.before ?? null,
      after: input.after ?? null,
      ip: input.ip || null,
      requestId: input.requestId || requestId || null,
      idempotencyKey: input.idempotencyKey || idempotencyKey || null,
      sourceService: input.sourceService || defaultSource,
    });
  }

  static fromRow(row) {
    if (!row) return null;
    return new AuditLogEntry({
      id: row.id,
      staffId: row.staff_id,
      actorRef: row.actor_ref,
      approvalId: row.approval_id,
      action: row.action,
      targetRef: row.target_ref,
      targetType: row.target_type,
      targetId: row.target_id,
      before: row.before_data,
      after: row.after_data,
      ip: row.ip_address,
      requestId: row.request_id,
      idempotencyKey: row.idempotency_key,
      sourceService: row.source_service,
      createdAt: row.created_at,
    });
  }

  toJSON() {
    return {
      id: this.id,
      staffId: this.staffId,
      actorRef: this.actorRef,
      approvalId: this.approvalId,
      action: this.action,
      targetRef: this.targetRef,
      targetType: this.targetType,
      targetId: this.targetId,
      before: this.before,
      after: this.after,
      ip: this.ip,
      requestId: this.requestId,
      idempotencyKey: this.idempotencyKey,
      sourceService: this.sourceService,
      createdAt: this.createdAt,
    };
  }
}
