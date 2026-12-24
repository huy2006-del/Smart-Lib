import { AppError } from '../../core/errors.js';

/**
 * Service ghi sổ cái dùng chung (gọi trong transaction của thanh toán hoặc hoàn tiền).
 * Đảm bảo idempotent theo idempotencyKey: gửi lặp trả về bản ghi cũ, không tạo dòng thứ 2.
 */
export function createLedgerService({ ledgerRepo }) {
    return {
        async recordLedgerEntry(
            { refundId = null, paymentId = null, idempotencyKey, amount, entryType },
            client
        ) {
            if (!idempotencyKey || typeof idempotencyKey !== 'string') {
                throw new AppError(400, 'INVALID_IDEMPOTENCY_KEY', 'Thiếu idempotency_key khi ghi sổ cái.');
            }
            if (!entryType || typeof entryType !== 'string') {
                throw new AppError(400, 'INVALID_ENTRY_TYPE', 'Thiếu entry_type khi ghi sổ cái.');
            }
            const numericAmount = Number(amount);
            if (!Number.isInteger(numericAmount) || numericAmount <= 0) {
                throw new AppError(400, 'INVALID_AMOUNT', 'Số tiền ghi sổ cái phải là số nguyên VND > 0.');
            }
            if (!paymentId && !refundId) {
                throw new AppError(400, 'MISSING_LEDGER_REF', 'Cần paymentId hoặc refundId khi ghi sổ cái.');
            }

            const inserted = await ledgerRepo.insertEntry(
                {
                    refundId,
                    paymentId,
                    idempotencyKey,
                    amount: numericAmount,
                    entryType,
                },
                client
            );

            if (inserted) {
                return { entry: inserted, created: true };
            }

            const existing = await ledgerRepo.findByIdempotencyKey(idempotencyKey, client);
            return { entry: existing, created: false };
        },
    };
}