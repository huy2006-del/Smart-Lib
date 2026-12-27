import { AppError } from '../../core/errors.js';

/**
 * Service `AlertW2Service` (UC-48 — Tuần 2):
 *  - Quét 6 nhóm bất thường từ cả BE 1 và BE 2, dedup theo time-bucket & mở lại khi tái diễn sau RESOLVED.
 *  - Quản lý vòng đời cảnh báo: OPEN -> ACKNOWLEDGED -> RESOLVED kèm ghi audit_log.
 */
export class AlertW2Service {
  constructor({ alertW2Repo, auditService, config, runInTx }) {
    this.alertW2Repo = alertW2Repo;
    this.auditService = auditService;
    this.config = config;
    this.runInTx = runInTx;
  }

  async evaluateAlerts({ windowHours = 24, printerErrorThreshold = 3 } = {}) {
    const candidates = await this.alertW2Repo.detectAnomalies({
      windowHours,
      refundStaffThreshold: this.config.ALERT_REFUND_STAFF_24H_COUNT,
      mfaFailThreshold: this.config.ALERT_MFA_FAIL_1H_COUNT,
      printerErrorThreshold,
    });

    if (candidates.length === 0) {
      return {
        windowHours,
        evaluated: 0,
        created: 0,
        reopened: 0,
        updated: 0,
        items: [],
      };
    }

    return this.runInTx(async (client) => {
      let created = 0;
      let reopened = 0;
      let updated = 0;
      const items = [];

      for (const candidate of candidates) {
        const res = await this.alertW2Repo.upsertAlert(candidate, client);
        if (res.inserted) {
          created += 1;
        } else if (res.reopened) {
          reopened += 1;
        } else {
          updated += 1;
        }
        items.push(res.alert);
      }

      return {
        windowHours,
        evaluated: candidates.length,
        created,
        reopened,
        updated,
        items,
      };
    });
  }

  async listAlerts(filters = {}) {
    return this.alertW2Repo.list(filters);
  }

  async acknowledgeAlert(id, input = {}, { user, requestId = null, ip = null } = {}) {
    if (!user?.id) {
      throw new AppError(401, 'UNAUTHORIZED', 'Thiếu thông tin nhân sự xác nhận cảnh báo');
    }

    return this.runInTx(async (client) => {
      const existing = await this.alertW2Repo.findByIdForUpdate(id, client);
      if (!existing) {
        throw new AppError(404, 'ALERT_NOT_FOUND', 'Không tìm thấy cảnh báo an ninh');
      }
      if (existing.status !== 'OPEN') {
        throw new AppError(
          409,
          'ALERT_STATUS_CONFLICT',
          `Chỉ được xác nhận cảnh báo đang ở trạng thái OPEN (hiện tại: ${existing.status})`
        );
      }

      const updated = await this.alertW2Repo.markAcknowledged(id, { userId: user.id }, client);

      await this.auditService.record(
        {
          staffId: user.id,
          action: 'SECURITY_ALERT_ACKNOWLEDGED',
          targetRef: `security_alert:${updated.id}`,
          targetType: 'security_alert',
          targetId: updated.id,
          before: { status: existing.status },
          after: { status: updated.status, note: input?.note ?? null },
          ip,
          sourceService: 'BE2',
        },
        { requestId, client }
      );

      return updated;
    });
  }

  async resolveAlert(id, input = {}, { user, requestId = null, ip = null } = {}) {
    if (!user?.id) {
      throw new AppError(401, 'UNAUTHORIZED', 'Thiếu thông tin nhân sự xử lý cảnh báo');
    }

    const resolutionNote = input?.resolutionNote ?? input?.note ?? null;

    return this.runInTx(async (client) => {
      const existing = await this.alertW2Repo.findByIdForUpdate(id, client);
      if (!existing) {
        throw new AppError(404, 'ALERT_NOT_FOUND', 'Không tìm thấy cảnh báo an ninh');
      }
      if (existing.status === 'RESOLVED') {
        throw new AppError(409, 'ALERT_ALREADY_RESOLVED', 'Cảnh báo an ninh này đã được xử lý trước đó');
      }

      const updated = await this.alertW2Repo.markResolved(
        id,
        { userId: user.id, resolutionNote },
        client
      );

      await this.auditService.record(
        {
          staffId: user.id,
          action: 'SECURITY_ALERT_RESOLVED',
          targetRef: `security_alert:${updated.id}`,
          targetType: 'security_alert',
          targetId: updated.id,
          before: { status: existing.status },
          after: { status: updated.status, resolutionNote },
          ip,
          sourceService: 'BE2',
        },
        { requestId, client }
      );

      return updated;
    });
  }
}

export function createAlertW2Service(deps) {
  return new AlertW2Service(deps);
}
