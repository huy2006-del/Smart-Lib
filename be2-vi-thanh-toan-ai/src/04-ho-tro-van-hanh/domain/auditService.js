import { AppError } from '../../core/errors.js';
import { AuditLogEntry } from './entities/AuditLogEntry.js';

export function normalizeAuditPayload(input, opts = {}) {
  return AuditLogEntry.fromInput(input, opts);
}

/**
 * Service `AuditService` (UC-48, AD-48, CL-2.5b).
 */
export class AuditService {
  constructor({ auditRepo, config }) {
    this.auditRepo = auditRepo;
    this.config = config;
  }

  /**
   * Ghi log với hỗ trợ chống trùng theo `idempotencyKey` (BE 1 `audit.py` outbox retry).
   */
  async recordWithMeta(input, { defaultSource = 'BE1', requestId = null, idempotencyKey = null, client = null } = {}) {
    const entry = AuditLogEntry.fromInput(input, { defaultSource, requestId, idempotencyKey });
    return this.auditRepo.insert(entry, client);
  }

  async record(input, opts = {}) {
    const { record } = await this.recordWithMeta(input, opts);
    return record;
  }

  async list(filters) {
    return this.auditRepo.list(filters);
  }

  async getById(id) {
    const item = await this.auditRepo.findById(id);
    if (!item) {
      throw new AppError(404, 'AUDIT_LOG_NOT_FOUND', 'Không tìm thấy bản ghi nhật ký kiểm toán');
    }
    return item;
  }

  async getAlerts({ windowHours = 24 } = {}) {
    const alerts = await this.auditRepo.findAlerts({
      windowHours,
      refundStaffThreshold: this.config.ALERT_REFUND_STAFF_24H_COUNT,
      mfaFailThreshold: this.config.ALERT_MFA_FAIL_1H_COUNT,
    });
    return {
      windowHours,
      total: alerts.length,
      items: alerts,
    };
  }
}

export function createAuditService(deps) {
  return new AuditService(deps);
}
