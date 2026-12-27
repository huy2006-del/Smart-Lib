import { getDb } from '../../core/db.js';

function mapSecurityAlertRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    alertType: row.alert_type,
    severity: row.severity,
    dedupKey: row.dedup_key,
    message: row.message,
    payload: row.payload || {},
    status: row.status,
    acknowledgedBy: row.acknowledged_by,
    acknowledgedAt: row.acknowledged_at,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    resolutionNote: row.resolution_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toDayBucket(dateValue) {
  const d = dateValue ? new Date(dateValue) : new Date();
  return d.toISOString().slice(0, 10);
}

function toHourBucket(dateValue) {
  const d = dateValue ? new Date(dateValue) : new Date();
  return d.toISOString().slice(0, 13);
}

export const alertW2Repo = {
  /**
   * Quét toàn bộ 6 nhóm bất thường từ cả BE 1 và BE 2 trong cửa sổ `windowHours`.
   */
  async detectAnomalies({
    windowHours = 24,
    refundStaffThreshold = 5,
    mfaFailThreshold = 5,
    printerErrorThreshold = 3,
  }) {
    const db = getDb();

    const [
      refundSpikes,
      selfActionAttempts,
      mfaSpikes,
      failedApprovals,
      invalidWebhooks,
      printerErrorSpikes,
      offlineAgents,
    ] = await Promise.all([
      db.query(
        `SELECT staff_id, COUNT(*)::int AS count, MAX(created_at) AS last_at
         FROM audit_log
         WHERE staff_id IS NOT NULL
           AND action IN ('REFUND_CREATED', 'REFUND_APPROVED', 'PRINT_REFUND', 'PRINT_REFUND_MANUAL', 'REFUND_ISSUED', 'PRINT_ERROR_MANUAL')
           AND created_at >= now() - make_interval(hours => $1)
         GROUP BY staff_id
         HAVING COUNT(*) >= $2
         ORDER BY count DESC`,
        [windowHours, refundStaffThreshold]
      ),
      db.query(
        `SELECT action,
                COALESCE(staff_id::text, actor_ref, target_ref, 'unknown') AS subject,
                COUNT(*)::int AS count,
                MAX(created_at) AS last_at,
                MAX(staff_id::text) AS staff_id,
                MAX(actor_ref) AS actor_ref,
                MAX(target_ref) AS target_ref,
                MAX(ip_address) AS ip_address
         FROM audit_log
         WHERE action IN ('SELF_REFUND_ATTEMPT', 'SELF_APPROVAL_ATTEMPT')
           AND created_at >= now() - make_interval(hours => $1)
         GROUP BY action, COALESCE(staff_id::text, actor_ref, target_ref, 'unknown')
         ORDER BY last_at DESC
         LIMIT 100`,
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
        `SELECT id, proposer_id, reviewer_id, action_type, target_ref, execution_error, decided_at, updated_at
         FROM approval_request
         WHERE status = 'APPROVED' AND execution_status = 'FAILED'
         ORDER BY decided_at DESC NULLS LAST
         LIMIT 100`
      ),
      db.query(
        `SELECT COALESCE(target_id, target_ref, ip_address, 'unknown') AS subject,
                COUNT(*)::int AS count,
                MAX(created_at) AS last_at,
                MAX(target_ref) AS target_ref,
                MAX(ip_address) AS ip_address
         FROM audit_log
         WHERE action = 'PAYMENT_WEBHOOK_INVALID'
           AND created_at >= now() - make_interval(hours => $1)
         GROUP BY COALESCE(target_id, target_ref, ip_address, 'unknown')
         ORDER BY last_at DESC
         LIMIT 100`,
        [windowHours]
      ),
      db.query(
        `SELECT COALESCE(target_id, target_ref, 'unknown') AS subject,
                COUNT(*)::int AS count,
                MAX(created_at) AS last_at,
                MAX(target_ref) AS target_ref
         FROM audit_log
         WHERE created_at >= now() - make_interval(hours => $1)
           AND (
             action IN ('PRINTER_ERROR', 'PRINTER_OFFLINE')
             OR (
               action = 'PRINTER_STATUS_CHANGED'
               AND COALESCE(after_data->>'status', '') IN ('ERROR', 'OFFLINE')
             )
           )
         GROUP BY COALESCE(target_id, target_ref, 'unknown')
         HAVING COUNT(*) >= $2
         ORDER BY count DESC`,
        [windowHours, printerErrorThreshold]
      ),
      db.query(
        `SELECT id, campus_id, version, last_seen
         FROM site_agent
         WHERE online = false
         ORDER BY last_seen DESC NULLS LAST
         LIMIT 50`
      ),
    ]);

    const candidates = [];

    for (const r of refundSpikes.rows) {
      const bucket = toDayBucket(r.last_at);
      candidates.push({
        alertType: 'REFUND_BURST',
        severity: 'HIGH',
        dedupKey: `REFUND_BURST:${r.staff_id}:${bucket}`,
        message: `Nhân sự ${r.staff_id} thực hiện ${r.count} lượt hoàn tiền trong ${windowHours} giờ gần nhất`,
        payload: { staffId: r.staff_id, count: r.count, lastAt: r.last_at, windowHours },
      });
    }

    for (const r of selfActionAttempts.rows) {
      const bucket = toHourBucket(r.last_at);
      candidates.push({
        alertType: r.action,
        severity: 'HIGH',
        dedupKey: `${r.action}:${r.subject}:${bucket}`,
        message: `Phát hiện ${r.count} lần thao tác bị chặn (${r.action}) bởi ${r.subject} trên ${r.target_ref}`,
        payload: {
          subject: r.subject,
          staffId: r.staff_id,
          actorRef: r.actor_ref,
          targetRef: r.target_ref,
          ip: r.ip_address,
          count: r.count,
          lastAt: r.last_at,
        },
      });
    }

    for (const r of mfaSpikes.rows) {
      const bucket = toHourBucket(r.last_at);
      candidates.push({
        alertType: 'MFA_BRUTE_FORCE',
        severity: 'MEDIUM',
        dedupKey: `MFA_BRUTE_FORCE:${r.subject}:${bucket}`,
        message: `Phát hiện ${r.count} lần nhập sai TOTP trong 1 giờ từ ${r.subject}`,
        payload: { subject: r.subject, count: r.count, lastAt: r.last_at },
      });
    }

    for (const r of failedApprovals.rows) {
      candidates.push({
        alertType: 'APPROVAL_EXECUTION_FAILED',
        severity: 'HIGH',
        dedupKey: `APPROVAL_EXECUTION_FAILED:${r.id}`,
        message: `Phê duyệt ${r.id} (${r.action_type}) đã APPROVED nhưng thực thi callback thất bại`,
        payload: {
          approvalId: r.id,
          proposerId: r.proposer_id,
          reviewerId: r.reviewer_id,
          actionType: r.action_type,
          targetRef: r.target_ref,
          executionError: r.execution_error,
          decidedAt: r.decided_at,
        },
      });
    }

    for (const r of invalidWebhooks.rows) {
      const bucket = toHourBucket(r.last_at);
      candidates.push({
        alertType: 'PAYMENT_WEBHOOK_INVALID',
        severity: 'HIGH',
        dedupKey: `PAYMENT_WEBHOOK_INVALID:${r.subject}:${bucket}`,
        message: `Phát hiện ${r.count} webhook thanh toán sai chữ ký HMAC trên ${r.target_ref || r.subject}`,
        payload: {
          subject: r.subject,
          targetRef: r.target_ref,
          ip: r.ip_address,
          count: r.count,
          lastAt: r.last_at,
        },
      });
    }

    for (const r of printerErrorSpikes.rows) {
      const bucket = toHourBucket(r.last_at);
      candidates.push({
        alertType: 'PRINTER_ERROR_BURST',
        severity: 'MEDIUM',
        dedupKey: `PRINTER_ERROR_BURST:printer:${r.subject}:${bucket}`,
        message: `Máy in ${r.target_ref || r.subject} chuyển ERROR/OFFLINE ${r.count} lần trong ${windowHours} giờ`,
        payload: {
          kind: 'PRINTER_STATUS_SPIKE',
          subject: r.subject,
          targetRef: r.target_ref,
          count: r.count,
          lastAt: r.last_at,
        },
      });
    }

    for (const r of offlineAgents.rows) {
      const bucket = toHourBucket(r.last_seen || new Date());
      candidates.push({
        alertType: 'PRINTER_ERROR_BURST',
        severity: 'MEDIUM',
        dedupKey: `PRINTER_ERROR_BURST:agent:${r.id}:${bucket}`,
        message: `Site agent ${r.id} (campus ${r.campus_id}) đang mất kết nối (offline)`,
        payload: {
          kind: 'AGENT_OFFLINE',
          agentId: r.id,
          campusId: r.campus_id,
          version: r.version,
          lastSeen: r.last_seen,
        },
      });
    }

    return candidates;
  },

  async upsertAlert(candidate, client = null) {
    const executor = client || getDb();
    const prevRes = await executor.query('SELECT status FROM security_alert WHERE dedup_key = $1', [
      candidate.dedupKey,
    ]);
    const prevStatus = prevRes.rows[0]?.status || null;

    const res = await executor.query(
      `INSERT INTO security_alert (alert_type, severity, dedup_key, message, payload, status)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'OPEN')
       ON CONFLICT (dedup_key) DO UPDATE SET
         severity = EXCLUDED.severity,
         message = EXCLUDED.message,
         payload = EXCLUDED.payload,
         status = CASE WHEN security_alert.status = 'RESOLVED' THEN 'OPEN' ELSE security_alert.status END,
         acknowledged_by = CASE WHEN security_alert.status = 'RESOLVED' THEN NULL ELSE security_alert.acknowledged_by END,
         acknowledged_at = CASE WHEN security_alert.status = 'RESOLVED' THEN NULL ELSE security_alert.acknowledged_at END,
         resolved_by = CASE WHEN security_alert.status = 'RESOLVED' THEN NULL ELSE security_alert.resolved_by END,
         resolved_at = CASE WHEN security_alert.status = 'RESOLVED' THEN NULL ELSE security_alert.resolved_at END,
         resolution_note = CASE WHEN security_alert.status = 'RESOLVED' THEN NULL ELSE security_alert.resolution_note END,
         updated_at = now()
       RETURNING *, (xmax = 0) AS was_inserted`,
      [
        candidate.alertType,
        candidate.severity,
        candidate.dedupKey,
        candidate.message,
        JSON.stringify(candidate.payload || {}),
      ]
    );

    const row = res.rows[0];
    const inserted = Boolean(row.was_inserted);
    return {
      alert: mapSecurityAlertRow(row),
      inserted,
      reopened: !inserted && prevStatus === 'RESOLVED',
    };
  },

  async findById(id, client = null) {
    const executor = client || getDb();
    const res = await executor.query('SELECT * FROM security_alert WHERE id = $1', [id]);
    return mapSecurityAlertRow(res.rows[0]);
  },

  async findByIdForUpdate(id, client) {
    const res = await client.query('SELECT * FROM security_alert WHERE id = $1 FOR UPDATE', [id]);
    return mapSecurityAlertRow(res.rows[0]);
  },

  async list(filters = {}) {
    const conditions = [];
    const params = [];

    if (filters.status) {
      params.push(filters.status);
      conditions.push(`status = $${params.length}`);
    }
    if (filters.severity) {
      params.push(filters.severity);
      conditions.push(`severity = $${params.length}`);
    }
    if (filters.alertType) {
      params.push(filters.alertType);
      conditions.push(`alert_type = $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 20;
    const offset = (page - 1) * pageSize;

    const db = getDb();
    const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM security_alert ${whereSql}`, params);
    const total = countRes.rows[0].total;

    params.push(pageSize, offset);
    const rowsRes = await db.query(
      `SELECT * FROM security_alert ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return {
      items: rowsRes.rows.map(mapSecurityAlertRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  },

  async markAcknowledged(id, { userId }, client) {
    const res = await client.query(
      `UPDATE security_alert
       SET status = 'ACKNOWLEDGED',
           acknowledged_by = $2,
           acknowledged_at = now(),
           updated_at = now()
       WHERE id = $1 AND status = 'OPEN'
       RETURNING *`,
      [id, userId]
    );
    return mapSecurityAlertRow(res.rows[0]);
  },

  async markResolved(id, { userId, resolutionNote = null }, client) {
    const res = await client.query(
      `UPDATE security_alert
       SET status = 'RESOLVED',
           resolved_by = $2,
           resolved_at = now(),
           resolution_note = $3,
           updated_at = now()
       WHERE id = $1 AND status IN ('OPEN', 'ACKNOWLEDGED')
       RETURNING *`,
      [id, userId, resolutionNote]
    );
    return mapSecurityAlertRow(res.rows[0]);
  },

  async findFailedApprovedApprovals({ limit = 50, actionType } = {}) {
    const params = [];
    const conditions = ["status = 'APPROVED'", "execution_status = 'FAILED'"];

    if (actionType) {
      params.push(actionType);
      conditions.push(`action_type = $${params.length}`);
    }

    params.push(limit);
    const res = await getDb().query(
      `SELECT id, proposer_id, reviewer_id, action_type, target_ref, execution_error, decided_at, created_at
       FROM approval_request
       WHERE ${conditions.join(' AND ')}
       ORDER BY decided_at ASC NULLS LAST, created_at ASC
       LIMIT $${params.length}`,
      params
    );
    return res.rows;
  },
};
