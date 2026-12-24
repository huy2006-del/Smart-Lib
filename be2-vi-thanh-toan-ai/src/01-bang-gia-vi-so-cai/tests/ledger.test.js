import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLedgerService } from '../domain/ledgerService.js';

function createFakeLedgerRepo() {
    const store = new Map();
    return {
        async insertEntry(payload) {
            if (store.has(payload.idempotencyKey)) {
                return null;
            }
            const row = {
                id: `ledger-${store.size + 1}`,
                refund_id: payload.refundId,
                payment_id: payload.paymentId,
                idempotency_key: payload.idempotencyKey,
                amount: String(payload.amount),
                entry_type: payload.entryType,
                posted_at: new Date().toISOString(),
            };
            store.set(payload.idempotencyKey, row);
            return row;
        },
        async findByIdempotencyKey(key) {
            return store.get(key) ?? null;
        },
    };
}

test('recordLedgerEntry ghi moi mot lan va chong ghi trung theo idempotencyKey', async () => {
    const ledgerRepo = createFakeLedgerRepo();
    const service = createLedgerService({ ledgerRepo });

    const first = await service.recordLedgerEntry({
        paymentId: 'pay-001',
        idempotencyKey: 'idem-pay-001',
        amount: 5000,
        entryType: 'PAYMENT',
    });
    assert.equal(first.created, true);
    assert.equal(first.entry.amount, '5000');

    const second = await service.recordLedgerEntry({
        paymentId: 'pay-001',
        idempotencyKey: 'idem-pay-001',
        amount: 5000,
        entryType: 'PAYMENT',
    });
    assert.equal(second.created, false);
    assert.equal(second.entry.id, first.entry.id);
});

test('recordLedgerEntry tu choi so tien am hoac khong phai so nguyen VND', async () => {
    const service = createLedgerService({ ledgerRepo: createFakeLedgerRepo() });

    await assert.rejects(
        () =>
            service.recordLedgerEntry({
                paymentId: 'pay-002',
                idempotencyKey: 'idem-pay-002',
                amount: 1000.5,
                entryType: 'PAYMENT',
            }),
        /so nguyen VND|số nguyên VND/
    );
});