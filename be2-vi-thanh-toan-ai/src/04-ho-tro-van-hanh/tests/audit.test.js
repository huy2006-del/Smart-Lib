import test from 'node:test';
import assert from 'node:assert/strict';
import { AuditLogEntry } from '../domain/entities/AuditLogEntry.js';
import { createAuditService, normalizeAuditPayload } from '../domain/auditService.js';

test('AuditLogEntry.fromInput tương thích 100% payload BE 1 (audit.py / http.py) và bất biến', () => {
  const payload = {
    actorId: '11111111-1111-4111-8111-111111111111',
    action: 'STAFF_LOGIN',
    targetType: 'USER',
    targetId: '11111111-1111-4111-8111-111111111111',
    before: null,
    after: { role: 'ADMIN' },
    ip: '10.10.1.25',
  };

  const entry = normalizeAuditPayload(payload, {
    defaultSource: 'BE1',
    requestId: 'req-abc',
    idempotencyKey: 'outbox-row-99',
  });
  assert.ok(entry instanceof AuditLogEntry);
  assert.equal(Object.isFrozen(entry), true);
  assert.equal(entry.staffId, '11111111-1111-4111-8111-111111111111');
  assert.equal(entry.actorRef, null);
  assert.equal(entry.targetRef, 'USER:11111111-1111-4111-8111-111111111111');
  assert.equal(entry.idempotencyKey, 'outbox-row-99');
  assert.equal(entry.sourceService, 'BE1');
});

test('AuditLogEntry.fromInput không crash khi actorId là chuỗi non-UUID (vd: scheduler)', () => {
  const entry = AuditLogEntry.fromInput({
    actorId: 'scheduler',
    action: 'JOB_01_RUN',
    targetType: 'print_job',
    targetId: 'batch-1',
  });
  assert.equal(entry.staffId, null);
  assert.equal(entry.actorRef, 'scheduler');
  assert.equal(entry.targetRef, 'print_job:batch-1');
});

test('AuditService.recordWithMeta chống trùng khi BE 1 outbox retry cùng Idempotency-Key', async () => {
  const seen = new Map();
  const repo = {
    async insert(entry) {
      if (entry.idempotencyKey && seen.has(entry.idempotencyKey)) {
        return { record: seen.get(entry.idempotencyKey), replayed: true };
      }
      const saved = { ...entry.toJSON(), id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
      if (entry.idempotencyKey) seen.set(entry.idempotencyKey, saved);
      return { record: saved, replayed: false };
    },
    async findById() {
      return null;
    },
  };

  const service = createAuditService({
    auditRepo: repo,
    config: { ALERT_REFUND_STAFF_24H_COUNT: 5, ALERT_MFA_FAIL_1H_COUNT: 5 },
  });

  const first = await service.recordWithMeta(
    { actorId: null, action: 'MFA_SETUP', targetType: 'USER', targetId: 'u1' },
    { idempotencyKey: 'outbox-1' }
  );
  const second = await service.recordWithMeta(
    { actorId: null, action: 'MFA_SETUP', targetType: 'USER', targetId: 'u1' },
    { idempotencyKey: 'outbox-1' }
  );

  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.equal(second.record.id, first.record.id);
});

test('AuditService.getById trả 404 khi không có bản ghi', async () => {
  const service = createAuditService({
    auditRepo: { findById: async () => null },
    config: { ALERT_REFUND_STAFF_24H_COUNT: 5, ALERT_MFA_FAIL_1H_COUNT: 5 },
  });
  await assert.rejects(
    () => service.getById('22222222-2222-4222-8222-222222222222'),
    (err) => err.status === 404 && err.code === 'AUDIT_LOG_NOT_FOUND'
  );
});
