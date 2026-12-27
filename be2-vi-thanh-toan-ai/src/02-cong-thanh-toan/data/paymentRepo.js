import { getDb } from '../../core/db.js';
import { AppError } from '../../core/errors.js';

function mapPaymentRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id ?? null,
    jobId: row.job_id ?? null,
    fineId: row.fine_id ?? null,
    provider: row.provider,
    amount: Number(row.amount),
    status: row.status,
    idempotencyKey: row.idempotency_key,
    providerRef: row.provider_ref ?? null,
    be1PaymentRef: row.be1_payment_ref ?? null,
    parentPaymentId: row.parent_payment_id ?? null,
    payUrl: row.pay_url ?? null,
    qrContent: row.qr_content ?? null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    description: row.description ?? null,
    providerPayload: row.provider_payload ?? null,
    paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function mapPgPaymentError(err) {
  if (err && err.code === '23505') {
    const constraint = err.constraint || '';
    if (constraint === 'uq_payment_job_success' || constraint === 'uq_payment_fine_success') {
      return new AppError(409, 'PAYMENT_ALREADY_SUCCEEDED', 'Giao dịch cho đối tượng này đã thanh toán thành công');
    }
    if (constraint === 'uq_payment_job_pending' || constraint === 'uq_payment_fine_pending') {
      return new AppError(409, 'PAYMENT_PENDING_EXISTS', 'Đã có giao dịch đang chờ thanh toán');
    }
  }
  return err;
}

export const paymentRepo = {
  async findByRef(ref, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT * FROM payment
       WHERE id::text = $1 OR provider_ref = $1 OR be1_payment_ref = $1
       ORDER BY (status = 'SUCCESS') DESC, (status = 'PENDING') DESC, created_at DESC
       LIMIT 1`,
      [ref]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async findByRefForUpdate(ref, client) {
    const res = await client.query(
      `SELECT * FROM payment
       WHERE id::text = $1 OR provider_ref = $1 OR be1_payment_ref = $1
       ORDER BY (status = 'SUCCESS') DESC, (status = 'PENDING') DESC, created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [ref]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async findAttemptByRef(ref, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT * FROM payment
       WHERE id::text = $1 OR provider_ref = $1
       ORDER BY (id::text = $1) DESC, created_at DESC
       LIMIT 1`,
      [ref]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async findAttemptByRefForUpdate(ref, client) {
    const res = await client.query(
      `SELECT * FROM payment
       WHERE id::text = $1 OR provider_ref = $1
       ORDER BY (id::text = $1) DESC, created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [ref]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async findSuccessByTarget({ jobId = null, fineId = null }, client = null) {
    const executor = client || getDb();
    if (jobId) {
      const res = await executor.query(
        `SELECT * FROM payment WHERE job_id = $1 AND status = 'SUCCESS' LIMIT 1`,
        [jobId]
      );
      return mapPaymentRow(res.rows[0]);
    }
    if (fineId) {
      const res = await executor.query(
        `SELECT * FROM payment WHERE fine_id = $1 AND status = 'SUCCESS' LIMIT 1`,
        [fineId]
      );
      return mapPaymentRow(res.rows[0]);
    }
    return null;
  },

  async findPendingByTargetForUpdate({ jobId = null, fineId = null }, client) {
    if (jobId) {
      const res = await client.query(
        `SELECT * FROM payment WHERE job_id = $1 AND status = 'PENDING' FOR UPDATE`,
        [jobId]
      );
      return mapPaymentRow(res.rows[0]);
    }
    if (fineId) {
      const res = await client.query(
        `SELECT * FROM payment WHERE fine_id = $1 AND status = 'PENDING' FOR UPDATE`,
        [fineId]
      );
      return mapPaymentRow(res.rows[0]);
    }
    return null;
  },

  async expirePendingByTarget({ jobId = null, fineId = null }, client) {
    if (jobId) {
      const res = await client.query(
        `UPDATE payment SET status = 'EXPIRED', updated_at = now()
         WHERE job_id = $1 AND status = 'PENDING'
         RETURNING *`,
        [jobId]
      );
      return res.rows.map(mapPaymentRow);
    }
    if (fineId) {
      const res = await client.query(
        `UPDATE payment SET status = 'EXPIRED', updated_at = now()
         WHERE fine_id = $1 AND status = 'PENDING'
         RETURNING *`,
        [fineId]
      );
      return res.rows.map(mapPaymentRow);
    }
    return [];
  },

  async expirePaymentById(id, client) {
    const res = await client.query(
      `UPDATE payment SET status = 'EXPIRED', updated_at = now()
       WHERE id = $1 AND status = 'PENDING'
       RETURNING *`,
      [id]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async insertPayment(data, client) {
    try {
      const res = await client.query(
        `INSERT INTO payment (
           id, user_id, job_id, fine_id, provider, amount, status,
           idempotency_key, provider_ref, be1_payment_ref, parent_payment_id,
           pay_url, qr_content, expires_at, description, provider_payload
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb)
         RETURNING *`,
        [
          data.id,
          data.userId ?? null,
          data.jobId ?? null,
          data.fineId ?? null,
          data.provider,
          Number(data.amount),
          data.status,
          data.idempotencyKey,
          data.providerRef ?? null,
          data.be1PaymentRef ?? null,
          data.parentPaymentId ?? null,
          data.payUrl ?? null,
          data.qrContent ?? null,
          data.expiresAt ?? null,
          data.description ?? null,
          data.providerPayload ? JSON.stringify(data.providerPayload) : null,
        ]
      );
      return mapPaymentRow(res.rows[0]);
    } catch (err) {
      throw mapPgPaymentError(err);
    }
  },

  async countAttemptsByTarget({ jobId = null, fineId = null }, client) {
    if (jobId) {
      const res = await client.query(`SELECT COUNT(*)::int AS total FROM payment WHERE job_id = $1`, [jobId]);
      return res.rows[0].total;
    }
    if (fineId) {
      const res = await client.query(`SELECT COUNT(*)::int AS total FROM payment WHERE fine_id = $1`, [fineId]);
      return res.rows[0].total;
    }
    return 1;
  },

  async markSuccessAtomic(id, providerPayload, client) {
    const res = await client.query(
      `UPDATE payment
       SET status = 'SUCCESS',
           paid_at = now(),
           updated_at = now(),
           provider_payload = COALESCE($2::jsonb, provider_payload)
       WHERE id = $1 AND status = 'PENDING'
       RETURNING *`,
      [id, providerPayload ? JSON.stringify(providerPayload) : null]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async markFailedAtomic(id, status, providerPayload, client) {
    const res = await client.query(
      `UPDATE payment
       SET status = $2,
           updated_at = now(),
           provider_payload = COALESCE($3::jsonb, provider_payload)
       WHERE id = $1 AND status = 'PENDING'
       RETURNING *`,
      [id, status, providerPayload ? JSON.stringify(providerPayload) : null]
    );
    return mapPaymentRow(res.rows[0]);
  },

  async insertNotification({ paymentId, eventKey, verified }, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `INSERT INTO payment_notification (payment_id, event_key, verified)
       VALUES ($1, $2, $3)
       ON CONFLICT (event_key) DO NOTHING
       RETURNING *`,
      [paymentId, eventKey, Boolean(verified)]
    );
    return res.rowCount > 0 ? res.rows[0] : null;
  },

  async insertInflowLedger({ paymentId, amount, idempotencyKey }, client) {
    const res = await client.query(
      `INSERT INTO ledger_entry (payment_id, idempotency_key, amount, entry_type)
       VALUES ($1, $2, $3, 'PAYMENT_INFLOW')
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [paymentId, idempotencyKey, Number(amount)]
    );
    return res.rowCount > 0 ? res.rows[0] : null;
  },

  async list(filters = {}, client = null) {
    const db = client || getDb();
    const conditions = [];
    const params = [];

    if (filters.userId) {
      params.push(filters.userId);
      conditions.push(`user_id = $${params.length}`);
    }
    if (filters.jobId) {
      params.push(filters.jobId);
      conditions.push(`job_id = $${params.length}`);
    }
    if (filters.fineId) {
      params.push(filters.fineId);
      conditions.push(`fine_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`status = $${params.length}`);
    }
    if (filters.provider) {
      params.push(filters.provider);
      conditions.push(`provider = $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 20;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM payment ${whereSql}`, params);
    const total = countRes.rows[0].total;

    params.push(pageSize, offset);
    const rowsRes = await db.query(
      `SELECT * FROM payment ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return {
      items: rowsRes.rows.map(mapPaymentRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  },
};
