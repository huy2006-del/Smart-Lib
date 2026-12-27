import { getDb } from '../../core/db.js';

export function mapRefundRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    approvalId: row.approval_id ?? null,
    paymentId: row.payment_id ?? null,
    jobId: row.job_id ?? null,
    fineId: row.fine_id ?? null,
    requestedBy: row.requested_by ?? null,
    approvedBy: row.approved_by ?? null,
    amount: Number(row.amount),
    freeSheets: Number(row.free_sheets ?? 0),
    status: row.status,
    reason: row.reason,
    idempotencyKey: row.idempotency_key ?? null,
    providerRefundRef: row.provider_refund_ref ?? null,
    be1RefundId: row.be1_refund_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

export function mapPaymentRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    jobId: row.job_id ?? null,
    fineId: row.fine_id ?? null,
    userId: row.user_id ?? null,
    provider: row.provider,
    amount: Number(row.amount),
    status: row.status,
    providerRef: row.provider_ref ?? null,
    be1PaymentRef: row.be1_payment_ref ?? null,
    createdAt: row.created_at,
  };
}

export const refundRepo = {
  async insert(data, client = null) {
    const executor = client || getDb();
    const hasId = Boolean(data.id);
    const cols = [
      ...(hasId ? ['id'] : []),
      'approval_id',
      'payment_id',
      'job_id',
      'fine_id',
      'requested_by',
      'approved_by',
      'amount',
      'free_sheets',
      'status',
      'reason',
      'idempotency_key',
      'provider_refund_ref',
      'be1_refund_id',
    ];
    const values = [
      ...(hasId ? [data.id] : []),
      data.approvalId ?? null,
      data.paymentId ?? null,
      data.jobId ?? null,
      data.fineId ?? null,
      data.requestedBy ?? null,
      data.approvedBy ?? null,
      data.amount,
      data.freeSheets ?? 0,
      data.status,
      data.reason,
      data.idempotencyKey ?? null,
      data.providerRefundRef ?? null,
      data.be1RefundId ?? null,
    ];
    const placeholders = values.map((_, idx) => `$${idx + 1}`).join(', ');
    const res = await executor.query(
      `INSERT INTO refund (${cols.join(', ')})
       VALUES (${placeholders})
       RETURNING *`,
      values
    );
    return mapRefundRow(res.rows[0]);
  },

  async findById(id, client = null) {
    const executor = client || getDb();
    const res = await executor.query('SELECT * FROM refund WHERE id = $1', [id]);
    return mapRefundRow(res.rows[0]);
  },

  async findByApprovalId(approvalId, client = null) {
    const executor = client || getDb();
    const res = await executor.query('SELECT * FROM refund WHERE approval_id = $1', [approvalId]);
    return mapRefundRow(res.rows[0]);
  },

  async findByIdempotencyKey(idempotencyKey, client = null) {
    const executor = client || getDb();
    const res = await executor.query('SELECT * FROM refund WHERE idempotency_key = $1', [idempotencyKey]);
    return mapRefundRow(res.rows[0]);
  },

  async findActiveByJobId(jobId, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT * FROM refund
       WHERE job_id = $1
         AND status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED')
       ORDER BY created_at DESC
       LIMIT 1`,
      [jobId]
    );
    return mapRefundRow(res.rows[0]);
  },

  async updateCompleted(id, { approvedBy = null, providerRefundRef = null, be1RefundId = null, freeSheets = 0 }, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `UPDATE refund
       SET status = 'COMPLETED',
           approved_by = COALESCE($2, approved_by),
           provider_refund_ref = COALESCE($3, provider_refund_ref),
           be1_refund_id = COALESCE($4, be1_refund_id),
           free_sheets = GREATEST(free_sheets, $5),
           updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [id, approvedBy, providerRefundRef, be1RefundId, freeSheets]
    );
    return mapRefundRow(res.rows[0]);
  },

  async syncRejectedOrCancelledForJob(jobId, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `UPDATE refund r
       SET status = a.status,
           approved_by = COALESCE(r.approved_by, a.reviewer_id),
           updated_at = now()
       FROM approval_request a
       WHERE r.approval_id = a.id
         AND r.job_id = $1
         AND r.status = 'PENDING'
         AND a.status IN ('REJECTED', 'CANCELLED')
       RETURNING r.*`,
      [jobId]
    );
    return res.rows.map(mapRefundRow);
  },

  async syncByRefundId(id, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `UPDATE refund r
       SET status = a.status,
           approved_by = COALESCE(r.approved_by, a.reviewer_id),
           updated_at = now()
       FROM approval_request a
       WHERE r.approval_id = a.id
         AND r.id = $1
         AND r.status = 'PENDING'
         AND a.status IN ('REJECTED', 'CANCELLED')
       RETURNING r.*`,
      [id]
    );
    return res.rows.map(mapRefundRow);
  },

  async syncAllPendingRejectedOrCancelled(client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `UPDATE refund r
       SET status = a.status,
           approved_by = COALESCE(r.approved_by, a.reviewer_id),
           updated_at = now()
       FROM approval_request a
       WHERE r.approval_id = a.id
         AND r.status = 'PENDING'
         AND a.status IN ('REJECTED', 'CANCELLED')
       RETURNING r.*`
    );
    return res.rows.map(mapRefundRow);
  },

  async sumDailyStaffRefunds(staffId, timeZone = 'Asia/Ho_Chi_Minh', client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT COALESCE(SUM(amount), 0)::bigint AS total
       FROM refund
       WHERE requested_by = $1
         AND status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED')
         AND (created_at AT TIME ZONE $2)::date = (now() AT TIME ZONE $2)::date`,
      [staffId, timeZone]
    );
    return Number(res.rows[0]?.total ?? 0);
  },

  async sumActiveOrCompletedByPaymentId(paymentId, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT COALESCE(SUM(amount), 0)::bigint AS total
       FROM refund
       WHERE payment_id = $1
         AND status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED')`,
      [paymentId]
    );
    return Number(res.rows[0]?.total ?? 0);
  },

  async findPaymentByRef(paymentRef, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT *
       FROM payment
       WHERE id::text = $1 OR provider_ref = $1 OR be1_payment_ref = $1
       ORDER BY (status = 'SUCCESS') DESC, created_at DESC
       LIMIT 1`,
      [paymentRef]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async findPaymentByJobId(jobId, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT *
       FROM payment
       WHERE job_id = $1
       ORDER BY (status = 'SUCCESS') DESC, created_at DESC
       LIMIT 1`,
      [jobId]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async list(filters = {}, client = null) {
    const executor = client || getDb();
    const conditions = [];
    const params = [];

    if (filters.status) {
      params.push(filters.status);
      conditions.push(`status = $${params.length}`);
    }
    if (filters.jobId) {
      params.push(filters.jobId);
      conditions.push(`job_id = $${params.length}`);
    }
    if (filters.paymentId) {
      params.push(filters.paymentId);
      conditions.push(`payment_id = $${params.length}`);
    }
    if (filters.requestedBy) {
      params.push(filters.requestedBy);
      conditions.push(`requested_by = $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 20;
    const offset = (page - 1) * pageSize;

    const countRes = await executor.query(`SELECT COUNT(*)::int AS total FROM refund ${whereSql}`, params);
    const total = countRes.rows[0].total;

    params.push(pageSize, offset);
    const rowsRes = await executor.query(
      `SELECT *
       FROM refund ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return {
      items: rowsRes.rows.map(mapRefundRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  },
};
