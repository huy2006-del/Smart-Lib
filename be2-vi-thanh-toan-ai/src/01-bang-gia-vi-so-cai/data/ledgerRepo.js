/**
 * Repository thao tác bảng ledger_entry (chỉ ghi thêm - append-only).
 * Khớp migration 001_init_be2_pilot.sql:
 *   id, refund_id, payment_id, idempotency_key, amount, entry_type, posted_at
 */
export function createLedgerRepo({ db }) {
    return {
        async findByIdempotencyKey(idempotencyKey, client = db) {
            const { rows } = await client.query(
                `SELECT id, refund_id, payment_id, idempotency_key, amount, entry_type, posted_at
         FROM ledger_entry
         WHERE idempotency_key = $1`,
                [idempotencyKey]
            );
            return rows[0] ?? null;
        },

        async insertEntry({ refundId = null, paymentId = null, idempotencyKey, amount, entryType }, client = db) {
            const { rows } = await client.query(
                `INSERT INTO ledger_entry (refund_id, payment_id, idempotency_key, amount, entry_type)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id, refund_id, payment_id, idempotency_key, amount, entry_type, posted_at`,
                [refundId, paymentId, idempotencyKey, amount, entryType]
            );
            return rows[0] ?? null;
        },

        async listByPaymentId(paymentId, client = db) {
            const { rows } = await client.query(
                `SELECT id, refund_id, payment_id, idempotency_key, amount, entry_type, posted_at
         FROM ledger_entry
         WHERE payment_id = $1
         ORDER BY posted_at ASC`,
                [paymentId]
            );
            return rows;
        },
    };
}