import { getDb } from '../../core/db.js';
import { AppError } from '../../core/errors.js';

function mapAgentRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    campusId: row.campus_id,
    name: row.name ?? null,
    version: row.version,
    status: row.status ?? 'ACTIVE',
    online: Boolean(row.online),
    lastSeen: row.last_seen ?? null,
    metadata: row.metadata ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

function mapPrinterRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    agentId: row.agent_id,
    campusId: row.campus_id ?? null,
    qrCode: row.qr_code,
    name: row.name ?? null,
    model: row.model ?? null,
    location: row.location ?? null,
    status: row.status,
    supportsColor: Boolean(row.supports_color),
    supportsA3: Boolean(row.supports_a3),
    agentOnline: row.agent_online !== undefined ? Boolean(row.agent_online) : undefined,
    agentStatus: row.agent_status ?? undefined,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

function mapDispatchRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    printerId: row.printer_id,
    jobId: row.job_id,
    jobCode: row.job_code,
    downloadUrl: row.download_url,
    sheets: Number(row.sheets),
    options: row.options ?? {},
    idempotencyKey: row.idempotency_key,
    status: row.status,
    createdAt: row.created_at ?? null,
    deliveredAt: row.delivered_at ?? null,
  };
}

function handlePgUniqueError(err) {
  if (err && err.code === '23505') {
    throw new AppError(409, 'DUPLICATE_PRINTER_QR', 'Mã QR máy in đã tồn tại trên hệ thống');
  }
  throw err;
}

export const printerRepo = {
  async findAgentById(id, client = null) {
    const db = client || getDb();
    const res = await db.query('SELECT * FROM site_agent WHERE id = $1', [id]);
    return mapAgentRow(res.rows[0]);
  },

  async findAgentByTokenHash(tokenHash, client = null) {
    const db = client || getDb();
    const res = await db.query('SELECT * FROM site_agent WHERE token_hash = $1 LIMIT 1', [tokenHash]);
    return mapAgentRow(res.rows[0]);
  },

  async upsertAgent(
    { id = null, campusId = null, name = null, version = '1.0.0', tokenHash, metadata = null },
    client = null
  ) {
    const db = client || getDb();
    if (id) {
      const existing = await db.query('SELECT id FROM site_agent WHERE id = $1 FOR UPDATE', [id]);
      if (existing.rowCount > 0) {
        const res = await db.query(
          `UPDATE site_agent
           SET campus_id = COALESCE($2, campus_id),
               name = COALESCE($3, name),
               version = COALESCE($4, version),
               token_hash = $5,
               metadata = COALESCE($6::jsonb, metadata),
               status = 'ACTIVE',
               online = true,
               last_seen = now(),
               updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [
            id,
            campusId,
            name,
            version,
            tokenHash,
            metadata !== undefined && metadata !== null ? JSON.stringify(metadata) : null,
          ]
        );
        return { agent: mapAgentRow(res.rows[0]), created: false };
      }
    }

    if (!campusId) {
      throw new AppError(400, 'CAMPUS_ID_REQUIRED', 'campusId là bắt buộc khi đăng ký agent mới');
    }

    const res = id
      ? await db.query(
          `INSERT INTO site_agent (id, campus_id, name, version, status, token_hash, metadata, online, last_seen)
           VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6::jsonb, true, now())
           RETURNING *`,
          [
            id,
            campusId,
            name,
            version,
            tokenHash,
            metadata !== undefined && metadata !== null ? JSON.stringify(metadata) : null,
          ]
        )
      : await db.query(
          `INSERT INTO site_agent (campus_id, name, version, status, token_hash, metadata, online, last_seen)
           VALUES ($1, $2, $3, 'ACTIVE', $4, $5::jsonb, true, now())
           RETURNING *`,
          [
            campusId,
            name,
            version,
            tokenHash,
            metadata !== undefined && metadata !== null ? JSON.stringify(metadata) : null,
          ]
        );
    return { agent: mapAgentRow(res.rows[0]), created: true };
  },

  async updateAgentHeartbeat(id, { version = null, online = true, metadata = null }, client = null) {
    const db = client || getDb();
    const res = await db.query(
      `UPDATE site_agent
       SET version = COALESCE($2, version),
           online = $3,
           metadata = COALESCE($4::jsonb, metadata),
           last_seen = now(),
           updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        version,
        online,
        metadata !== undefined && metadata !== null ? JSON.stringify(metadata) : null,
      ]
    );
    return mapAgentRow(res.rows[0]);
  },

  async listAgents(filters = {}, client = null) {
    const db = client || getDb();
    const conditions = [];
    const params = [];

    if (filters.campusId) {
      params.push(filters.campusId);
      conditions.push(`campus_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`status = $${params.length}`);
    }
    if (filters.online !== undefined) {
      params.push(filters.online);
      conditions.push(`online = $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 20;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM site_agent ${whereSql}`, params);
    const total = countRes.rows[0].total;

    params.push(pageSize, offset);
    const rowsRes = await db.query(
      `SELECT * FROM site_agent ${whereSql}
       ORDER BY created_at DESC NULLS LAST, id ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return {
      items: rowsRes.rows.map(mapAgentRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  },

  async listPrintersByAgent(agentId, client = null) {
    const db = client || getDb();
    const res = await db.query(
      `SELECT p.*, a.campus_id, a.online AS agent_online, a.status AS agent_status
       FROM printer p
       JOIN site_agent a ON a.id = p.agent_id
       WHERE p.agent_id = $1
       ORDER BY p.qr_code ASC`,
      [agentId]
    );
    return res.rows.map(mapPrinterRow);
  },

  async findPrinterById(id, client = null) {
    const db = client || getDb();
    const res = await db.query(
      `SELECT p.*, a.campus_id, a.online AS agent_online, a.status AS agent_status
       FROM printer p
       JOIN site_agent a ON a.id = p.agent_id
       WHERE p.id = $1`,
      [id]
    );
    return mapPrinterRow(res.rows[0]);
  },

  async findPrinterByQr(qrCode, client = null) {
    const db = client || getDb();
    const res = await db.query(
      `SELECT p.*, a.campus_id, a.online AS agent_online, a.status AS agent_status
       FROM printer p
       JOIN site_agent a ON a.id = p.agent_id
       WHERE p.qr_code = $1`,
      [qrCode]
    );
    return mapPrinterRow(res.rows[0]);
  },

  async createPrinter(
    { id = null, agentId, qrCode, name = null, model = null, location = null, status = 'READY', supportsColor = false, supportsA3 = false },
    client = null
  ) {
    const db = client || getDb();
    try {
      const res = id
        ? await db.query(
            `INSERT INTO printer (id, agent_id, qr_code, name, model, location, status, supports_color, supports_a3)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING *`,
            [id, agentId, qrCode, name, model, location, status, supportsColor, supportsA3]
          )
        : await db.query(
            `INSERT INTO printer (agent_id, qr_code, name, model, location, status, supports_color, supports_a3)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING *`,
            [agentId, qrCode, name, model, location, status, supportsColor, supportsA3]
          );
      return this.findPrinterById(res.rows[0].id, client);
    } catch (err) {
      handlePgUniqueError(err);
    }
  },

  async upsertPrinterForAgent(agentId, item, client = null) {
    const db = client || getDb();
    const targetId = item.printerId || item.id || null;
    try {
      if (targetId) {
        const existing = await db.query('SELECT * FROM printer WHERE id = $1 FOR UPDATE', [targetId]);
        if (existing.rowCount > 0) {
          if (existing.rows[0].agent_id !== agentId) {
            throw new AppError(409, 'PRINTER_AGENT_MISMATCH', 'Máy in thuộc agent khác');
          }
          await db.query(
            `UPDATE printer
             SET qr_code = $2,
                 name = COALESCE($3, name),
                 model = COALESCE($4, model),
                 location = COALESCE($5, location),
                 status = COALESCE($6, status),
                 supports_color = COALESCE($7, supports_color),
                 supports_a3 = COALESCE($8, supports_a3),
                 updated_at = now()
             WHERE id = $1`,
            [
              targetId,
              item.qrCode,
              item.name ?? null,
              item.model ?? null,
              item.location ?? null,
              item.status ?? null,
              item.supportsColor ?? null,
              item.supportsA3 ?? null,
            ]
          );
          return this.findPrinterById(targetId, client);
        }
        return this.createPrinter({ id: targetId, agentId, ...item }, client);
      }

      const byQr = await db.query('SELECT * FROM printer WHERE qr_code = $1 FOR UPDATE', [item.qrCode]);
      if (byQr.rowCount > 0) {
        if (byQr.rows[0].agent_id !== agentId) {
          throw new AppError(409, 'DUPLICATE_PRINTER_QR', 'Mã QR đã gắn cho máy in của agent khác');
        }
        await db.query(
          `UPDATE printer
           SET name = COALESCE($2, name),
               model = COALESCE($3, model),
               location = COALESCE($4, location),
               status = COALESCE($5, status),
               supports_color = COALESCE($6, supports_color),
               supports_a3 = COALESCE($7, supports_a3),
               updated_at = now()
           WHERE id = $1`,
          [
            byQr.rows[0].id,
            item.name ?? null,
            item.model ?? null,
            item.location ?? null,
            item.status ?? null,
            item.supportsColor ?? null,
            item.supportsA3 ?? null,
          ]
        );
        return this.findPrinterById(byQr.rows[0].id, client);
      }

      return this.createPrinter({ agentId, ...item }, client);
    } catch (err) {
      handlePgUniqueError(err);
    }
  },

  async listPrinters(filters = {}, client = null) {
    const db = client || getDb();
    const conditions = [];
    const params = [];

    if (filters.campusId) {
      params.push(filters.campusId);
      conditions.push(`a.campus_id = $${params.length}`);
    }
    if (filters.agentId) {
      params.push(filters.agentId);
      conditions.push(`p.agent_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`p.status = $${params.length}`);
    }
    if (filters.qrCode) {
      params.push(filters.qrCode);
      conditions.push(`p.qr_code = $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 20;
    const offset = (page - 1) * pageSize;

    const countRes = await db.query(
      `SELECT COUNT(*)::int AS total
       FROM printer p
       JOIN site_agent a ON a.id = p.agent_id
       ${whereSql}`,
      params
    );
    const total = countRes.rows[0].total;

    params.push(pageSize, offset);
    const rowsRes = await db.query(
      `SELECT p.*, a.campus_id, a.online AS agent_online, a.status AS agent_status
       FROM printer p
       JOIN site_agent a ON a.id = p.agent_id
       ${whereSql}
       ORDER BY p.qr_code ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return {
      items: rowsRes.rows.map(mapPrinterRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  },

  async updatePrinterStatus(id, status, client = null) {
    const db = client || getDb();
    const res = await db.query(
      `UPDATE printer
       SET status = $2, updated_at = now()
       WHERE id = $1
       RETURNING id`,
      [id, status]
    );
    if (res.rowCount === 0) return null;
    return this.findPrinterById(id, client);
  },

  async updatePrinterFields(id, { status, supportsColor, supportsA3 }, client = null) {
    const db = client || getDb();
    const res = await db.query(
      `UPDATE printer
       SET status = COALESCE($2, status),
           supports_color = COALESCE($3, supports_color),
           supports_a3 = COALESCE($4, supports_a3),
           updated_at = now()
       WHERE id = $1
       RETURNING id`,
      [id, status ?? null, supportsColor ?? null, supportsA3 ?? null]
    );
    if (res.rowCount === 0) return null;
    return this.findPrinterById(id, client);
  },

  async updatePrinterQr(id, qrCode, client = null) {
    const db = client || getDb();
    try {
      const res = await db.query(
        `UPDATE printer
         SET qr_code = $2, updated_at = now()
         WHERE id = $1
         RETURNING id`,
        [id, qrCode]
      );
      if (res.rowCount === 0) return null;
      return this.findPrinterById(id, client);
    } catch (err) {
      handlePgUniqueError(err);
    }
  },

  async createJobDispatch(
    { printerId, jobId, jobCode, downloadUrl, sheets, options = {}, idempotencyKey },
    client = null
  ) {
    const db = client || getDb();
    const res = await db.query(
      `INSERT INTO printer_job_dispatch (
         printer_id, job_id, job_code, download_url, sheets, options, idempotency_key, status
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, 'QUEUED')
       RETURNING *`,
      [printerId, jobId, jobCode, downloadUrl, sheets, JSON.stringify(options ?? {}), idempotencyKey]
    );
    return mapDispatchRow(res.rows[0]);
  },

  async claimQueuedDispatchesForAgent(agentId, client = null) {
    const db = client || getDb();
    const res = await db.query(
      `WITH claimed AS (
         SELECT d.id
         FROM printer_job_dispatch d
         JOIN printer p ON p.id = d.printer_id
         WHERE p.agent_id = $1 AND d.status = 'QUEUED'
         ORDER BY d.created_at ASC
         FOR UPDATE OF d SKIP LOCKED
       )
       UPDATE printer_job_dispatch d
       SET status = 'DELIVERED', delivered_at = now()
       FROM claimed
       WHERE d.id = claimed.id
       RETURNING d.*`,
      [agentId]
    );
    return res.rows.map(mapDispatchRow);
  },
};
