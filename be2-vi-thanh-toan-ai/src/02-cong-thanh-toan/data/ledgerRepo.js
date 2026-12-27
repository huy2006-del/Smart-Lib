import { getDb } from '../../core/db.js';

export function mapLedgerRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    refundId: row.refund_id ?? null,
    paymentId: row.payment_id ?? null,
    idempotencyKey: row.idempotency_key,
    amount: Number(row.amount),
    entryType: row.entry_type,
    postedAt: row.posted_at,
  };
}

export const ledgerRepo = {
  /**
   * Ghi 1 bút toán sổ cái (append-only, idempotent theo idempotency_key).
   */
  async insertEntry({ refundId = null, paymentId = null, idempotencyKey, amount, entryType }, client = null) {
    const executor = client || getDb();
    const res = await executor.query(
      `INSERT INTO ledger_entry (refund_id, payment_id, idempotency_key, amount, entry_type)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [refundId, paymentId, idempotencyKey, amount, entryType]
    );

    if (res.rowCount > 0) {
      return { entry: mapLedgerRow(res.rows[0]), replayed: false };
    }

    const existing = await executor.query('SELECT * FROM ledger_entry WHERE idempotency_key = $1', [idempotencyKey]);
    return { entry: mapLedgerRow(existing.rows[0]), replayed: true };
  },

  async recordRefundOutflow({ refundId, paymentId = null, amount, idempotencyKey }, client = null) {
    const key = idempotencyKey || `refund-out:${refundId}`;
    return this.insertEntry(
      {
        refundId,
        paymentId,
        idempotencyKey: key,
        amount,
        entryType: 'REFUND_OUTFLOW',
      },
      client
    );
  },

  async findByIdempotencyKey(idempotencyKey, client = null) {
    const executor = client || getDb();
    const res = await executor.query('SELECT * FROM ledger_entry WHERE idempotency_key = $1', [idempotencyKey]);
    return mapLedgerRow(res.rows[0]);
  },

  async listByRefundId(refundId, client = null) {
    const executor = client || getDb();
    const res = await executor.query('SELECT * FROM ledger_entry WHERE refund_id = $1 ORDER BY posted_at DESC', [
      refundId,
    ]);
    return res.rows.map(mapLedgerRow);
  },
};
