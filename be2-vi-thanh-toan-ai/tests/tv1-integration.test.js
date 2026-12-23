import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { loadConfig } from '../src/core/config.js';
import { createApp } from '../src/app.js';

const JWT_SECRET = 'integration-test-jwt-secret-key-32chars!';
const SERVICE_TOKEN = 'integration-test-service-token-123';

function startTestServer() {
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: 8000,
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/unused',
    JWT_SECRET,
    SERVICE_TOKEN,
    STAFF_MFA_REQUIRED: 'true',
    STAFF_REFRESH_TOKEN_TTL: '12',
    PAYMENT_MODE: 'PER_JOB',
    SCHEDULER_ENABLED: 'false',
  });

  const savedAudits = [];
  const idemMap = new Map();
  const fakeAuditService = {
    async recordWithMeta(input, meta) {
      if (meta.idempotencyKey && idemMap.has(meta.idempotencyKey)) {
        return { record: idemMap.get(meta.idempotencyKey), replayed: true };
      }
      const rec = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ...input, ...meta };
      savedAudits.push(rec);
      if (meta.idempotencyKey) idemMap.set(meta.idempotencyKey, rec);
      return { record: rec, replayed: false };
    },
    async record(input, meta) {
      return (await this.recordWithMeta(input, meta)).record;
    },
    async list() {
      return { items: savedAudits, pagination: { page: 1, pageSize: 20, total: savedAudits.length, totalPages: 1 } };
    },
    async getById() {
      return savedAudits[0] || null;
    },
    async getAlerts() {
      return { windowHours: 24, total: 0, items: [] };
    },
  };

  const app = createApp(config, {
    auditService: fakeAuditService,
    dbHealth: async () => ({ ok: true, latencyMs: 1 }),
  });

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        savedAudits,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('HTTP Contract BE 2 <-> BE 1: Outbox Idempotency, BE 1 JWT claims, AT-14 MFA, BR-16 12h TTL, CON-03 Wallet', async () => {
  const srv = await startTestServer();
  const nowSec = Math.floor(Date.now() / 1000);
  try {
    // 1. Health + X-Request-Id
    const hRes = await fetch(`${srv.baseUrl}/health`, { headers: { 'x-request-id': 'be1-trace-001' } });
    assert.equal(hRes.status, 200);
    assert.equal(hRes.headers.get('x-request-id'), 'be1-trace-001');

    // 2. BE 1 audit_outbox gửi lần 1 & retry lần 2 cùng Idempotency-Key -> KHÔNG tạo trùng
    const auditPayload = {
      actorId: '11111111-1111-4111-8111-111111111111',
      action: 'STAFF_LOGIN',
      targetType: 'USER',
      targetId: '11111111-1111-4111-8111-111111111111',
      ip: '127.0.0.1',
    };
    const r1 = await fetch(`${srv.baseUrl}/audit-logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN, 'idempotency-key': 'outbox-42' },
      body: JSON.stringify(auditPayload),
    });
    assert.equal(r1.status, 201);

    const r2 = await fetch(`${srv.baseUrl}/audit-logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN, 'idempotency-key': 'outbox-42' },
      body: JSON.stringify(auditPayload),
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('idempotent-replayed'), 'true');
    assert.equal(srv.savedAudits.length, 1);

    // 3. Chặn dùng refresh token gọi API quản trị (khớp BE 1 bao_mat.py)
    const refreshTok = jwt.sign(
      { sub: '22222222-2222-4222-8222-222222222222', grp: 'STAFF', typ: 'refresh', role: 'ADMIN', mfa: true },
      JWT_SECRET
    );
    const refRes = await fetch(`${srv.baseUrl}/audit-logs`, { headers: { authorization: `Bearer ${refreshTok}` } });
    assert.equal(refRes.status, 401);
    assert.equal((await refRes.json()).code, 'TOKEN_INVALID');

    // 4. AT-14: Nhân sự chưa 2FA (mfa: false) -> 401 MFA_REQUIRED (khớp BE 1)
    const noMfaTok = jwt.sign(
      { sub: '22222222-2222-4222-8222-222222222222', grp: 'STAFF', typ: 'access', role: 'ADMIN', mfa: false, staff_since: nowSec },
      JWT_SECRET
    );
    const mfaRes = await fetch(`${srv.baseUrl}/audit-logs`, { headers: { authorization: `Bearer ${noMfaTok}` } });
    assert.equal(mfaRes.status, 401);
    assert.equal((await mfaRes.json()).code, 'MFA_REQUIRED');

    // 5. BR-16: Phiên nhân sự quá 12 giờ (staff_since cũ hơn 12h) -> 401 TOKEN_INVALID
    const expiredStaffTok = jwt.sign(
      {
        sub: '22222222-2222-4222-8222-222222222222',
        grp: 'STAFF',
        typ: 'access',
        role: 'ADMIN',
        mfa: true,
        staff_since: nowSec - 13 * 3600,
      },
      JWT_SECRET
    );
    const expRes = await fetch(`${srv.baseUrl}/audit-logs`, { headers: { authorization: `Bearer ${expiredStaffTok}` } });
    assert.equal(expRes.status, 401);
    assert.equal((await expRes.json()).code, 'TOKEN_INVALID');

    // 6. ADMIN có 2FA + trong 12h -> 200 OK
    const validAdminTok = jwt.sign(
      {
        sub: '22222222-2222-4222-8222-222222222222',
        grp: 'STAFF',
        typ: 'access',
        role: 'ADMIN',
        cps: [],
        nets: [],
        mfa: true,
        ver: 1,
        staff_since: nowSec - 60,
      },
      JWT_SECRET
    );
    const okList = await fetch(`${srv.baseUrl}/audit-logs`, { headers: { authorization: `Bearer ${validAdminTok}` } });
    assert.equal(okList.status, 200);

    // 7. CON-03: Ví nội bộ bị tắt ở PER_JOB -> 403 WALLET_DISABLED
    const walletRes = await fetch(`${srv.baseUrl}/wallet/holds`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({ userId: 'u1', amount: 1000 }),
    });
    assert.equal(walletRes.status, 403);
    assert.equal((await walletRes.json()).code, 'WALLET_DISABLED');

    // 8. OpenAPI JSON có đủ tuyến TV1 (kể cả retry-execution)
    const oa = await (await fetch(`${srv.baseUrl}/openapi.json`)).json();
    assert.ok(oa.paths['/approvals/{id}/decision']);
    assert.ok(oa.paths['/approvals/{id}/retry-execution']);
  } finally {
    await srv.close();
  }
});
