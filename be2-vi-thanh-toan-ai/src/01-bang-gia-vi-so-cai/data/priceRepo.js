import { getDb } from '../../core/db.js';
import { AppError } from '../../core/errors.js';

function mapRuleRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    tableId: row.table_id,
    readerGroup: row.reader_group,
    paperSize: row.paper_size,
    color: Boolean(row.color),
    sides: Number(row.sides),
    unitPrice: Number(row.unit_price),
  };
}

function mapTableRow(row, rules = undefined) {
  if (!row) return null;
  const out = {
    id: row.id,
    version: row.version,
    name: row.name ?? null,
    description: row.description ?? null,
    validFrom: row.valid_from ? new Date(row.valid_from).toISOString() : null,
    validTo: row.valid_to ? new Date(row.valid_to).toISOString() : null,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
  if (rules !== undefined) {
    out.rules = rules;
  }
  return out;
}

function mapPgPricingError(err) {
  if (err && err.code === '23P01') {
    return new AppError(
      409,
      'PRICE_TABLE_OVERLAP',
      'Khoảng thời gian hiệu lực của bảng giá bị chồng lấn với bảng giá đã có'
    );
  }
  if (err && err.code === '23505') {
    return new AppError(409, 'DUPLICATE_PRICE_TABLE_VERSION', 'Phiên bản bảng giá (version) đã tồn tại');
  }
  if (err && err.code === '23514') {
    return new AppError(422, 'INVALID_DATE_RANGE', 'Khoảng thời gian hiệu lực của bảng giá không hợp lệ');
  }
  return err;
}

export const priceRepo = {
  async listTables({ active, page = 1, pageSize = 20 }, client = null) {
    const db = client || getDb();
    const conditions = [];
    const params = [];

    if (active === true) {
      conditions.push('valid_from <= now() AND (valid_to IS NULL OR valid_to > now())');
    } else if (active === false) {
      conditions.push('(valid_from > now() OR (valid_to IS NOT NULL AND valid_to <= now()))');
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM price_table ${whereSql}`, params);
    const total = countRes.rows[0].total;

    const offset = (page - 1) * pageSize;
    params.push(pageSize, offset);
    const rowsRes = await db.query(
      `SELECT * FROM price_table ${whereSql}
       ORDER BY valid_from DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    const tables = rowsRes.rows;
    if (tables.length === 0) {
      return {
        items: [],
        pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) || 1 },
      };
    }

    const tableIds = tables.map((t) => t.id);
    const rulesRes = await db.query(
      `SELECT * FROM price_rule
       WHERE table_id = ANY($1::uuid[])
       ORDER BY reader_group ASC, paper_size ASC, color ASC, sides ASC`,
      [tableIds]
    );
    const rulesByTable = new Map();
    for (const r of rulesRes.rows) {
      if (!rulesByTable.has(r.table_id)) rulesByTable.set(r.table_id, []);
      rulesByTable.get(r.table_id).push(mapRuleRow(r));
    }

    return {
      items: tables.map((t) => mapTableRow(t, rulesByTable.get(t.id) || [])),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) || 1 },
    };
  },

  async findTableById(id, client = null) {
    const executor = client || getDb();
    const res = await executor.query('SELECT * FROM price_table WHERE id = $1', [id]);
    if (res.rowCount === 0) return null;

    const rulesRes = await executor.query(
      `SELECT * FROM price_rule
       WHERE table_id = $1
       ORDER BY reader_group ASC, paper_size ASC, color ASC, sides ASC`,
      [id]
    );
    return mapTableRow(res.rows[0], rulesRes.rows.map(mapRuleRow));
  },

  async findTableByIdForUpdate(id, client) {
    const res = await client.query('SELECT * FROM price_table WHERE id = $1 FOR UPDATE', [id]);
    if (res.rowCount === 0) return null;
    return mapTableRow(res.rows[0]);
  },

  async insertTable(data, client) {
    try {
      const res = await client.query(
        `INSERT INTO price_table (version, valid_from, valid_to, name, description, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          data.version,
          data.validFrom,
          data.validTo ?? null,
          data.name ?? null,
          data.description ?? null,
          data.createdBy ?? null,
        ]
      );
      return mapTableRow(res.rows[0], []);
    } catch (err) {
      throw mapPgPricingError(err);
    }
  },

  async updateTable(id, patch, client) {
    const sets = [];
    const params = [id];

    if (patch.version !== undefined) {
      params.push(patch.version);
      sets.push(`version = $${params.length}`);
    }
    if (patch.name !== undefined) {
      params.push(patch.name);
      sets.push(`name = $${params.length}`);
    }
    if (patch.description !== undefined) {
      params.push(patch.description);
      sets.push(`description = $${params.length}`);
    }
    if (patch.validFrom !== undefined) {
      params.push(patch.validFrom);
      sets.push(`valid_from = $${params.length}`);
    }
    if (patch.validTo !== undefined) {
      params.push(patch.validTo);
      sets.push(`valid_to = $${params.length}`);
    }
    sets.push('updated_at = now()');

    try {
      const res = await client.query(
        `UPDATE price_table SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
        params
      );
      if (res.rowCount === 0) return null;
      return mapTableRow(res.rows[0]);
    } catch (err) {
      throw mapPgPricingError(err);
    }
  },

  async closeTable(id, closeAt, client) {
    try {
      const res = await client.query(
        `UPDATE price_table
         SET valid_to = $2, updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [id, closeAt]
      );
      if (res.rowCount === 0) return null;
      return mapTableRow(res.rows[0]);
    } catch (err) {
      throw mapPgPricingError(err);
    }
  },

  async upsertRules(tableId, rules, client) {
    const upserted = [];
    for (const rule of rules) {
      const res = await client.query(
        `INSERT INTO price_rule (table_id, reader_group, paper_size, color, sides, unit_price)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (table_id, reader_group, paper_size, color, sides)
         DO UPDATE SET unit_price = EXCLUDED.unit_price
         RETURNING *`,
        [tableId, rule.readerGroup, rule.paperSize, Boolean(rule.color), Number(rule.sides), Number(rule.unitPrice)]
      );
      upserted.push(mapRuleRow(res.rows[0]));
    }
    return upserted;
  },

  async findEffectiveRule({ readerGroup, paperSize, color, sides, at = new Date() }, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `SELECT pr.*, pt.version AS table_version
       FROM price_table pt
       JOIN price_rule pr ON pr.table_id = pt.id
       WHERE pt.valid_from <= $1
         AND (pt.valid_to IS NULL OR pt.valid_to > $1)
         AND pr.reader_group = $2
         AND pr.paper_size = $3
         AND pr.color = $4
         AND pr.sides = $5
       ORDER BY pt.valid_from DESC
       LIMIT 1`,
      [at, readerGroup, paperSize, Boolean(color), Number(sides)]
    );
    return mapRuleRow(res.rows[0]);
  },

  async insertSnapshot({ ruleId, userId, amount, billableSheets, expiresAt }, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `INSERT INTO price_snapshot (rule_id, user_id, amount, billable_sheets, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [ruleId, userId, Number(amount), Number(billableSheets), expiresAt]
    );
    const row = res.rows[0];
    return {
      id: row.id,
      ruleId: row.rule_id,
      userId: row.user_id,
      amount: Number(row.amount),
      billableSheets: Number(row.billable_sheets),
      expiresAt: new Date(row.expires_at).toISOString(),
      usedAt: row.used_at ? new Date(row.used_at).toISOString() : null,
    };
  },
};
