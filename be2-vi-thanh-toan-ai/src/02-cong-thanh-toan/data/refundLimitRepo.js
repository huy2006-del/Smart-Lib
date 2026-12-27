import { getDb } from '../../core/db.js';

export function mapRefundLimitRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    staffId: row.staff_id,
    perAction: Number(row.per_action),
    perDay: Number(row.per_day),
    validFrom: row.valid_from,
    validTo: row.valid_to ?? null,
    updatedBy: row.updated_by ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export const refundLimitRepo = {
  async findActiveForStaff(staffId, at = new Date(), client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT *
       FROM refund_limit
       WHERE staff_id = $1
         AND valid_from <= $2
         AND (valid_to IS NULL OR valid_to > $2)
       ORDER BY valid_from DESC, created_at DESC
       LIMIT 1`,
      [staffId, at]
    );
    return mapRefundLimitRow(res.rows[0]);
  },

  async upsertForStaff({ staffId, perAction, perDay, validFrom = new Date(), validTo = null, updatedBy = null }, client = null) {
    const executor = client || getDb();
    const effectiveFrom = validFrom instanceof Date ? validFrom : new Date(validFrom);

    // Đóng các cấu hình đang mở trước đó của nhân sự tại thời điểm effectiveFrom
    await executor.query(
      `UPDATE refund_limit
       SET valid_to = GREATEST(valid_from + interval '1 millisecond', $2::timestamptz),
           updated_by = COALESCE($3, updated_by),
           updated_at = now()
       WHERE staff_id = $1
         AND valid_from <= $2::timestamptz
         AND (valid_to IS NULL OR valid_to > $2::timestamptz)`,
      [staffId, effectiveFrom, updatedBy]
    );

    const res = await executor.query(
      `INSERT INTO refund_limit (staff_id, per_action, per_day, valid_from, valid_to, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [staffId, perAction, perDay, effectiveFrom, validTo, updatedBy]
    );
    return mapRefundLimitRow(res.rows[0]);
  },

  async list({ staffId, activeOnly = false, page = 1, pageSize = 50 } = {}, client = null) {
    const executor = client || getDb();
    const conditions = [];
    const params = [];

    if (staffId) {
      params.push(staffId);
      conditions.push(`staff_id = $${params.length}`);
    }
    if (activeOnly) {
      conditions.push(`valid_from <= now() AND (valid_to IS NULL OR valid_to > now())`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * pageSize;

    const countRes = await executor.query(`SELECT COUNT(*)::int AS total FROM refund_limit ${whereSql}`, params);
    const total = countRes.rows[0].total;

    params.push(pageSize, offset);
    const rowsRes = await executor.query(
      `SELECT *
       FROM refund_limit ${whereSql}
       ORDER BY valid_from DESC, created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return {
      items: rowsRes.rows.map(mapRefundLimitRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  },
};
