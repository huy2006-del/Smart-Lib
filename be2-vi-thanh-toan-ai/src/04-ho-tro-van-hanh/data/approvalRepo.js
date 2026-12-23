import { getDb } from '../../core/db.js';
import { ApprovalRequest } from '../domain/entities/ApprovalRequest.js';

export const approvalRepo = {
  async insert(data, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `INSERT INTO approval_request (
         proposer_id, action_type, target_ref, reason, amount,
         status, campus_id, payload, request_id
       )
       VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7::jsonb, $8)
       RETURNING *`,
      [
        data.proposerId,
        data.actionType,
        data.targetRef,
        data.reason,
        data.amount ?? null,
        data.campusId ?? null,
        data.payload !== undefined && data.payload !== null ? JSON.stringify(data.payload) : null,
        data.requestId ?? null,
      ]
    );
    return ApprovalRequest.fromRow(res.rows[0]);
  },

  async findById(id, client = null) {
    const executor = client || getDb();
    const res = await executor.query('SELECT * FROM approval_request WHERE id = $1', [id]);
    return ApprovalRequest.fromRow(res.rows[0]);
  },

  async findByIdForUpdate(id, client) {
    const res = await client.query('SELECT * FROM approval_request WHERE id = $1 FOR UPDATE', [id]);
    return ApprovalRequest.fromRow(res.rows[0]);
  },

  async updateDecision(id, { status, reviewerId, note }, client) {
    const res = await client.query(
      `UPDATE approval_request
       SET status = $2,
           reviewer_id = $3,
           decision_note = $4,
           decided_at = now()
       WHERE id = $1 AND status = 'PENDING' AND proposer_id <> $3
       RETURNING *`,
      [id, status, reviewerId, note ?? null]
    );
    return ApprovalRequest.fromRow(res.rows[0]);
  },

  async updateCancelled(id, { note }, client) {
    const res = await client.query(
      `UPDATE approval_request
       SET status = 'CANCELLED',
           decision_note = COALESCE($2, decision_note),
           decided_at = now()
       WHERE id = $1 AND status = 'PENDING'
       RETURNING *`,
      [id, note ?? null]
    );
    return ApprovalRequest.fromRow(res.rows[0]);
  },

  async updateExecutionResult(id, { executionStatus, executionError = null }) {
    const res = await getDb().query(
      `UPDATE approval_request
       SET execution_status = $2,
           execution_error = $3,
           executed_at = CASE WHEN $2 IN ('SUCCEEDED', 'SKIPPED') THEN now() ELSE executed_at END
       WHERE id = $1
       RETURNING *`,
      [id, executionStatus, executionError]
    );
    return ApprovalRequest.fromRow(res.rows[0]);
  },

  async list(filters) {
    const conditions = [];
    const params = [];

    if (filters.status) {
      params.push(filters.status);
      conditions.push(`status = $${params.length}`);
    }
    if (filters.actionType) {
      params.push(filters.actionType);
      conditions.push(`action_type = $${params.length}`);
    }
    if (filters.proposerId) {
      params.push(filters.proposerId);
      conditions.push(`proposer_id = $${params.length}`);
    }
    if (filters.campusId) {
      params.push(filters.campusId);
      conditions.push(`campus_id = $${params.length}`);
    }
    if (filters.targetRef) {
      params.push(`%${filters.targetRef}%`);
      conditions.push(`target_ref ILIKE $${params.length}`);
    }
    if (filters.restrictToProposerId) {
      params.push(filters.restrictToProposerId);
      conditions.push(`proposer_id = $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 20;
    const offset = (page - 1) * pageSize;

    const countRes = await getDb().query(`SELECT COUNT(*)::int AS total FROM approval_request ${whereSql}`, params);
    const total = countRes.rows[0].total;

    params.push(pageSize, offset);
    const rowsRes = await getDb().query(
      `SELECT * FROM approval_request ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return {
      items: rowsRes.rows.map((r) => ApprovalRequest.fromRow(r)),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  },
};
