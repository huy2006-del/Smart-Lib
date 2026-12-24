import { getDb } from '../../core/db.js';
import { AuditLogEntry } from '../domain/entities/AuditLogEntry.js';

export const auditRepo = {
  /**
   * Ghi 1 dòng audit_log (chỉ ghi thêm).
   * Nếu có `idempotencyKey` (BE 1 `audit.py` gửi qua outbox `gui_bu`), dùng ON CONFLICT DO NOTHING
   * và trả về bản ghi cũ cùng cờ `replayed: true` để chống trùng tuyệt đối.
   */
  async insert(entry, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `INSERT INTO audit_log (
         staff_id, actor_ref, approval_id, action, target_ref,
         target_type, target_id, before_data, after_data,
         ip_address, request_id, idempotency_key, source_service
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13)
       ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
       RETURNING *`,
      [
        entry.staffId ?? null,
        entry.actorRef ?? null,
        entry.approvalId ?? null,
        entry.action,
        entry.targetRef,
        entry.targetType ?? null,
        entry.targetId ?? null,
        entry.before !== undefined && entry.before !== null ? JSON.stringify(entry.before) : null,
        entry.after !== undefined && entry.after !== null ? JSON.stringify(entry.after) : null,
        entry.ip ?? null,
        entry.requestId ?? null,
        entry.idempotencyKey ?? null,
        entry.sourceService || 'BE2',
      ]
    );

    if (res.rowCount > 0) {
      return { record: AuditLogEntry.fromRow(res.rows[0]), replayed: false };
    }

    // Trùng idempotency_key -> đọc lại bản ghi đã lưu trước đó
    const existing = await executor.query('SELECT * FROM audit_log WHERE idempotency_key = $1', [
      entry.idempotencyKey,
    ]);
    return { record: AuditLogEntry.fromRow(existing.rows[0]), replayed: true };
  },

  async findById(id) {
    const res = await getDb().query('SELECT * FROM audit_log WHERE id = $1', [id]);
    return AuditLogEntry.fromRow(res.rows[0]);
  },

  async list(filters) {
    const conditions = [];
    const params = [];

    if (filters.action) {
      params.push(filters.action);
      conditions.push(`action = $${params.length}`);
    }
    if (filters.staffId) {
      params.push(filters.staffId);
      conditions.push(`staff_id = $${params.length}`);
    }
    if (filters.approvalId) {
      params.push(filters.approvalId);
      conditions.push(`approval_id = $${params.length}`);
    }
    if (filters.targetType) {
      params.push(filters.targetType);
      conditions.push(`target_type = $${params.length}`);
    }
    if (filters.targetRef) {
      params.push(`%${filters.targetRef}%`);
      conditions.push(`target_ref ILIKE $${params.length}`);
    }
    if (filters.sourceService) {
      params.push(filters.sourceService);
      conditions.push(`source_service = $${params.length}`);
    }
    if (filters.from) {
      params.push(filters.from);
      conditions.push(`created_at >= $${params.length}`);
    }
    if (filters.to) {
      params.push(filters.to);
      conditions.push(`created_at <= $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 20;
    const offset = (page - 1) * pageSize;

    const countRes = await getDb().query(`SELECT COUNT(*)::int AS total FROM audit_log ${whereSql}`, params);
    const total = countRes.rows[0].total;

    params.push(pageSize, offset);
    const rowsRes = await getDb().query(
      `SELECT * FROM audit_log ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return {
      items: rowsRes.rows.map((r) => AuditLogEntry.fromRow(r)),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  },

  async findAlerts({ windowHours, refundStaffThreshold, mfaFailThreshold }) {
    const db = getDb();

    const [refundSpikes, selfActionAttempts, mfaSpikes, failedApprovals] = await Promise.all([
      db.query(
        `SELECT staff_id, COUNT(*)::int AS count, MAX(created_at) AS last_at
         FROM audit_log
         WHERE staff_id IS NOT NULL
           AND action IN ('REFUND_CREATED', 'REFUND_APPROVED', 'PRINT_REFUND', 'REFUND_ISSUED', 'PRINT_ERROR_MANUAL')
           AND created_at >= now() - make_interval(hours => $1)
         GROUP BY staff_id
         HAVING COUNT(*) >= $2
         ORDER BY count DESC`,
        [windowHours, refundStaffThreshold]
      ),
      db.query(
        `SELECT id, staff_id, actor_ref, action, target_ref, ip_address, created_at
         FROM audit_log
         WHERE action IN ('SELF_REFUND_ATTEMPT', 'SELF_APPROVAL_ATTEMPT')
           AND created_at >= now() - make_interval(hours => $1)
         ORDER BY created_at DESC
         LIMIT 50`,
        [windowHours]
      ),
      db.query(
        `SELECT COALESCE(staff_id::text, actor_ref, ip_address, 'unknown') AS subject,
                COUNT(*)::int AS count,
                MAX(created_at) AS last_at
         FROM audit_log
         WHERE action IN ('MFA_INVALID', 'MFA_FAILED')
           AND created_at >= now() - interval '1 hour'
         GROUP BY subject
         HAVING COUNT(*) >= $1
         ORDER BY count DESC`,
        [mfaFailThreshold]
      ),
      db.query(
        `SELECT id, proposer_id, reviewer_id, action_type, target_ref, execution_error, decided_at
         FROM approval_request
         WHERE status = 'APPROVED' AND execution_status = 'FAILED'
         ORDER BY decided_at DESC NULLS LAST
         LIMIT 50`
      ),
    ]);

    const alerts = [];
    for (const r of refundSpikes.rows) {
      alerts.push({
        type: 'REFUND_BURST',
        severity: 'HIGH',
        message: `Nhân sự ${r.staff_id} thực hiện ${r.count} lượt hoàn tiền trong ${windowHours} giờ gần nhất`,
        data: { staffId: r.staff_id, count: r.count, lastAt: r.last_at },
      });
    }
    for (const r of selfActionAttempts.rows) {
      alerts.push({
        type: r.action,
        severity: 'HIGH',
        message: `Phát hiện thao tác bị chặn (${r.action}) trên ${r.target_ref}`,
        data: {
          auditId: r.id,
          staffId: r.staff_id,
          actorRef: r.actor_ref,
          targetRef: r.target_ref,
          ip: r.ip_address,
          createdAt: r.created_at,
        },
      });
    }
    for (const r of mfaSpikes.rows) {
      alerts.push({
        type: 'MFA_BRUTE_FORCE',
        severity: 'MEDIUM',
        message: `Phát hiện ${r.count} lần nhập sai TOTP trong 1 giờ từ ${r.subject}`,
        data: { subject: r.subject, count: r.count, lastAt: r.last_at },
      });
    }
    for (const r of failedApprovals.rows) {
      alerts.push({
        type: 'APPROVAL_EXECUTION_FAILED',
        severity: 'HIGH',
        message: `Phê duyệt ${r.id} (${r.action_type}) đã APPROVED nhưng thực thi callback thất bại`,
        data: {
          approvalId: r.id,
          actionType: r.action_type,
          targetRef: r.target_ref,
          executionError: r.execution_error,
          decidedAt: r.decided_at,
        },
      });
    }

    return alerts;
  },
};
