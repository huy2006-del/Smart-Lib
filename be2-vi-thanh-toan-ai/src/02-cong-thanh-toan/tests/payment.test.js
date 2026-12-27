import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { AppError } from '../../core/errors.js';
import { createAuthMiddleware } from '../../core/middleware/auth.js';
import { errorHandler } from '../../core/middleware/errorHandler.js';
import { requestIdMiddleware } from '../../core/middleware/requestId.js';
import { createPaymentRoutes } from '../api/paymentStubRoutes.js';
import {
  createPaymentSchema,
  retryPaymentSchema,
  webhookPaymentSchema,
} from '../domain/paymentSchemas.js';
import { createPaymentService } from '../domain/paymentService.js';
import { canonicalizeWebhookPayload, createSandboxGateway } from '../domain/providers/sandboxGateway.js';

const USER_ID = '11111111-1111-4111-8111-111111111101';
const OTHER_USER_ID = '11111111-1111-4111-8111-111111111199';
const ADMIN_ID = '11111111-1111-4111-8111-111111111102';
const JOB_ID = '55555555-5555-4555-8555-555555555501';
const FINE_ID = '66666666-6666-4666-8666-666666666601';
const JWT_SECRET = 'payment-unit-test-jwt-secret-32chars';
const SERVICE_TOKEN = 'payment-unit-test-service-token';

function createInMemoryPaymentEnv({ be1Behavior = {} } = {}) {
  const payments = [];
  const notifications = [];
  const ledgers = [];
  const audits = [];
  const idempotency = new Map();
  const be1Calls = [];

  const advisoryLocks = [];

  // Mock PostgreSQL client compatible with core/idempotency.js SQL queries
  const fakeDbClient = {
    async query(sql, params = []) {
      if (sql.includes('pg_advisory_xact_lock')) {
        advisoryLocks.push(params[0]);
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM idempotency_record')) {
        const key = `${params[0]}::${params[1]}`;
        const row = idempotency.get(key);
        return row ? { rowCount: 1, rows: [row] } : { rowCount: 0, rows: [] };
      }
      if (sql.includes('INSERT INTO idempotency_record')) {
        const key = `${params[0]}::${params[1]}`;
        if (!idempotency.has(key)) {
          idempotency.set(key, {
            request_hash: params[2],
            status_code: params[3],
            response_body: JSON.parse(params[4]),
          });
        }
        return { rowCount: 1, rows: [] };
      }
      throw new Error(`Unexpected SQL in mock client: ${sql}`);
    },
  };

  function sortPayments(list) {
    return [...list].sort((a, b) => {
      const score = (p) => (p.status === 'SUCCESS' ? 2 : p.status === 'PENDING' ? 1 : 0);
      if (score(b) !== score(a)) return score(b) - score(a);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  const mockRepo = {
    async findByRef(ref) {
      const matches = payments.filter((p) => p.id === ref || p.providerRef === ref || p.be1PaymentRef === ref);
      return sortPayments(matches)[0] || null;
    },
    async findByRefForUpdate(ref) {
      return this.findByRef(ref);
    },
    async findAttemptByRef(ref) {
      const matches = payments.filter((p) => p.id === ref || p.providerRef === ref);
      matches.sort((a, b) => {
        const aExact = a.id === ref ? 1 : 0;
        const bExact = b.id === ref ? 1 : 0;
        if (bExact !== aExact) return bExact - aExact;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      return matches[0] || null;
    },
    async findAttemptByRefForUpdate(ref) {
      return this.findAttemptByRef(ref);
    },
    async findSuccessByTarget({ jobId = null, fineId = null }) {
      return (
        payments.find(
          (p) =>
            p.status === 'SUCCESS' &&
            ((jobId && p.jobId === jobId) || (fineId && p.fineId === fineId))
        ) || null
      );
    },
    async findPendingByTargetForUpdate({ jobId = null, fineId = null }) {
      return (
        payments.find(
          (p) =>
            p.status === 'PENDING' &&
            ((jobId && p.jobId === jobId) || (fineId && p.fineId === fineId))
        ) || null
      );
    },
    async expirePendingByTarget({ jobId = null, fineId = null }) {
      const expired = [];
      for (const p of payments) {
        if (p.status === 'PENDING' && ((jobId && p.jobId === jobId) || (fineId && p.fineId === fineId))) {
          p.status = 'EXPIRED';
          expired.push({ ...p });
        }
      }
      return expired;
    },
    async expirePaymentById(id) {
      const p = payments.find((item) => item.id === id && item.status === 'PENDING');
      if (!p) return null;
      p.status = 'EXPIRED';
      return { ...p };
    },
    async insertPayment(data) {
      const rec = {
        ...data,
        expiresAt: data.expiresAt instanceof Date ? data.expiresAt.toISOString() : data.expiresAt,
        paidAt: null,
        createdAt: new Date(Date.now() + payments.length).toISOString(),
        updatedAt: new Date().toISOString(),
      };
      payments.push(rec);
      return { ...rec };
    },
    async countAttemptsByTarget({ jobId = null, fineId = null }) {
      if (!jobId && !fineId) return 1;
      return payments.filter((p) => (jobId && p.jobId === jobId) || (fineId && p.fineId === fineId)).length;
    },
    async markSuccessAtomic(id, providerPayload) {
      const p = payments.find((item) => item.id === id && item.status === 'PENDING');
      if (!p) return null;
      p.status = 'SUCCESS';
      p.paidAt = new Date().toISOString();
      p.providerPayload = providerPayload;
      return { ...p };
    },
    async markFailedAtomic(id, status, providerPayload) {
      const p = payments.find((item) => item.id === id && item.status === 'PENDING');
      if (!p) return null;
      p.status = status;
      p.providerPayload = providerPayload;
      return { ...p };
    },
    async insertNotification({ paymentId, eventKey, verified }) {
      if (notifications.some((n) => n.eventKey === eventKey)) return null;
      const rec = { id: `notif-${notifications.length + 1}`, paymentId, eventKey, verified };
      notifications.push(rec);
      return rec;
    },
    async insertInflowLedger({ paymentId, amount, idempotencyKey }) {
      if (ledgers.some((l) => l.idempotencyKey === idempotencyKey)) return null;
      const rec = { id: `le-${ledgers.length + 1}`, paymentId, amount, idempotencyKey, entryType: 'PAYMENT_INFLOW' };
      ledgers.push(rec);
      return rec;
    },
    async list(filters = {}) {
      const items = payments.filter((p) => {
        if (filters.userId && p.userId !== filters.userId) return false;
        if (filters.jobId && p.jobId !== filters.jobId) return false;
        if (filters.fineId && p.fineId !== filters.fineId) return false;
        if (filters.status && p.status !== filters.status) return false;
        if (filters.provider && p.provider !== filters.provider) return false;
        return true;
      });
      return { items, pagination: { page: 1, pageSize: 20, total: items.length, totalPages: 1 } };
    },
  };

  const be1Client = {
    async notifyPrintJobPaymentSucceeded(jobId, body, opts) {
      be1Calls.push({ fn: 'notifyPrintJobPaymentSucceeded', jobId, body, opts });
      if (be1Behavior.failSuccessCallback) throw new AppError(503, 'BE1_UNAVAILABLE', 'BE 1 down');
      return { ok: true };
    },
    async notifyPrintJobPaymentFailed(jobId, body, opts) {
      be1Calls.push({ fn: 'notifyPrintJobPaymentFailed', jobId, body, opts });
      return { ok: true };
    },
    async notifyFinePaymentSucceeded(fineId, body, opts) {
      be1Calls.push({ fn: 'notifyFinePaymentSucceeded', fineId, body, opts });
      if (be1Behavior.failSuccessCallback) throw new AppError(503, 'BE1_UNAVAILABLE', 'BE 1 down');
      return { ok: true };
    },
  };

  const auditService = {
    async record(entry) {
      audits.push(entry);
      return entry;
    },
  };

  const gateway = createSandboxGateway({
    momoSecretKey: 'test-momo-secret',
    vietqrWebhookSecret: 'test-vietqr-secret',
  });

  const service = createPaymentService({
    paymentRepo: mockRepo,
    gateway,
    be1Client,
    auditService,
    config: { isProduction: false },
    runInTx: async (fn) => fn(fakeDbClient),
  });

  return { service, gateway, payments, notifications, ledgers, audits, be1Calls, advisoryLocks };
}

test('sandboxGateway: sinh payUrl/qrContent và ký/kiểm tra HMAC-SHA256 chuẩn xác', () => {
  const gw = createSandboxGateway({
    momoSecretKey: 'momo-key',
    vietqrWebhookSecret: 'vietqr-key',
  });
  const intent = gw.createPaymentIntent({
    paymentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    amount: 15000,
    provider: 'VIETQR',
    expiresAt: new Date('2026-06-01T00:15:00Z'),
  });
  assert.equal(intent.provider, 'VIETQR');
  assert.match(intent.providerRef, /^VQR-/);
  assert.match(intent.payUrl, /amount=15000/);
  assert.match(intent.qrContent, /SMARTLIB15000/);

  const sig1 = gw.signWebhook('MOMO', { status: 'SUCCESS', paymentRef: 'p1', eventKey: 'ev1', amount: 15000 });
  const sig2 = gw.signWebhook('MOMO', { amount: 15000, eventKey: 'ev1', paymentRef: 'p1', status: 'SUCCESS', signature: 'ignored' });
  assert.equal(sig1, sig2);
  assert.equal(gw.verifyWebhookSignature('MOMO', { paymentRef: 'p1', eventKey: 'ev1', status: 'SUCCESS', amount: 15000 }, sig1), true);
  assert.equal(gw.verifyWebhookSignature('MOMO', { paymentRef: 'p1', eventKey: 'ev1', status: 'SUCCESS', amount: 99999 }, sig1), false);
  assert.equal(gw.verifyWebhookSignature('VIETQR', { paymentRef: 'p1', eventKey: 'ev1', status: 'SUCCESS', amount: 15000 }, sig1), false);

  // Branch coverage cho sandboxGateway & paymentSchemas
  assert.equal(gw.verifyWebhookSignature('MOMO', { a: 1 }, ''), false);
  assert.equal(gw.verifyWebhookSignature('MOMO', { a: 1 }, null), false);
  assert.equal(gw.verifyWebhookSignature('MOMO', { a: 1 }, 'short'), false);
  assert.equal(canonicalizeWebhookPayload(null), '{}');
  assert.equal(canonicalizeWebhookPayload({ items: [{ b: 2, a: 1 }] }), '{"items":[{"b":2,"a":1}]}');

  const defaultGw = createSandboxGateway();
  const defaultIntent = defaultGw.createPaymentIntent({ amount: 5000, expiresAt: '2026-06-01T00:15:00Z' });
  assert.equal(defaultIntent.provider, 'MOMO');
  assert.match(defaultIntent.providerRef, /^MOMO-/);

  // paymentSchemas branch cases
  assert.equal(
    createPaymentSchema.parse({ userId: USER_ID, refType: 'FINE', refId: FINE_ID, amount: 1000, provider: 'vietqr' })
      .provider,
    'VIETQR'
  );
  assert.throws(() =>
    createPaymentSchema.parse({ userId: USER_ID, refType: 'FINE', refId: FINE_ID, amount: 1000, provider: 'ZALOPAY' })
  );
  assert.throws(() => retryPaymentSchema.parse({ provider: 'UNKNOWN' }));
  assert.ok(webhookPaymentSchema.parse({ eventId: 'ev-id-1', providerRef: 'MOMO-1', status: 'FAILED' }));
  assert.throws(() => webhookPaymentSchema.parse({ paymentRef: 'p1', status: 'SUCCESS' }));
  assert.throws(() => webhookPaymentSchema.parse({ eventKey: 'ev-1', status: 'SUCCESS' }));
});

test('PaymentService (UC-15): optional provider, Idempotency-Key replay & conflict, tự hết hạn PENDING cũ', async () => {
  const env = createInMemoryPaymentEnv();

  // 1. BE 1 gọi không gửi `provider` -> mặc định MOMO, trả đủ payUrl + qrContent
  const created = await env.service.createPayment(
    {
      userId: USER_ID,
      refType: 'PRINT_JOB',
      refId: JOB_ID,
      amount: 12000,
      description: 'Smart-Lib in P-00001',
    },
    { idempotencyKey: `${JOB_ID}:pay`, requestId: 'req-p1' }
  );
  assert.equal(created.statusCode, 201);
  assert.equal(created.replayed, false);
  assert.ok(created.body.paymentRef);
  assert.ok(created.body.payUrl);
  assert.ok(created.body.qrContent);
  assert.equal(env.payments[0].be1PaymentRef, created.body.paymentRef);

  // 2. Replay cùng Idempotency-Key & payload -> trả lại response cũ
  const replay = await env.service.createPayment(
    {
      userId: USER_ID,
      refType: 'PRINT_JOB',
      refId: JOB_ID,
      amount: 12000,
      description: 'Smart-Lib in P-00001',
    },
    { idempotencyKey: `${JOB_ID}:pay`, requestId: 'req-p2' }
  );
  assert.equal(replay.replayed, true);
  assert.equal(replay.body.paymentRef, created.body.paymentRef);
  assert.equal(env.payments.length, 1);

  // 3. Dùng lại Idempotency-Key với payload khác -> 409 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD
  await assert.rejects(
    () =>
      env.service.createPayment(
        {
          userId: USER_ID,
          refType: 'PRINT_JOB',
          refId: JOB_ID,
          amount: 15000,
          description: 'Khác số tiền',
        },
        { idempotencyKey: `${JOB_ID}:pay` }
      ),
    (err) => err.status === 409 && err.code === 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD'
  );

  // 4. Tạo giao dịch mới khi đang còn PENDING chưa hết hạn -> 409 PAYMENT_PENDING_EXISTS
  await assert.rejects(
    () =>
      env.service.createPayment(
        {
          userId: USER_ID,
          refType: 'PRINT_JOB',
          refId: JOB_ID,
          amount: 12000,
        },
        { idempotencyKey: `${JOB_ID}:pay:other` }
      ),
    (err) => err.status === 409 && err.code === 'PAYMENT_PENDING_EXISTS'
  );

  // 5. Nếu PENDING cũ đã quá expires_at -> tự chuyển EXPIRED và tạo mới được
  env.payments[0].expiresAt = new Date(Date.now() - 60_000).toISOString();
  const recreated = await env.service.createPayment(
    {
      userId: USER_ID,
      refType: 'PRINT_JOB',
      refId: JOB_ID,
      amount: 12000,
      provider: 'VIETQR',
    },
    { idempotencyKey: `${JOB_ID}:pay:new` }
  );
  assert.equal(recreated.statusCode, 201);
  assert.equal(env.payments[0].status, 'EXPIRED');
  assert.equal(env.payments[1].status, 'PENDING');
  assert.equal(env.payments[1].provider, 'VIETQR');
});

test('PaymentService (UC-15): Retry giữ nguyên be1PaymentRef, Webhook HMAC, dedup eventKey, SQ-05 callback & chặn retry sau SUCCESS', async () => {
  const env = createInMemoryPaymentEnv();

  // Tạo giao dịch ban đầu (MOMO)
  const p1 = await env.service.createPayment(
    { userId: USER_ID, refType: 'PRINT_JOB', refId: JOB_ID, amount: 20000, description: 'In tài liệu' },
    { idempotencyKey: 'init-pay-1' }
  );
  const originalRef = p1.body.paymentRef;

  // Retry sang VIETQR
  const r1 = await env.service.retryPayment(
    originalRef,
    { provider: 'VIETQR' },
    { user: { id: USER_ID, isStaff: false }, idempotencyKey: 'retry-1' }
  );
  assert.equal(r1.statusCode, 201);
  assert.notEqual(r1.body.paymentRef, originalRef);
  assert.equal(r1.body.be1PaymentRef, originalRef);
  assert.equal(r1.body.attempt, 2);
  assert.equal(env.payments[0].status, 'EXPIRED');
  assert.equal(env.payments[1].parentPaymentId, originalRef);

  // Chặn người khác retry giao dịch không phải của mình
  await assert.rejects(
    () =>
      env.service.retryPayment(
        r1.body.paymentRef,
        {},
        { user: { id: OTHER_USER_ID, isStaff: false }, idempotencyKey: 'retry-unauth' }
      ),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );

  // Webhook sai chữ ký -> 401 INVALID_WEBHOOK_SIGNATURE + audit PAYMENT_WEBHOOK_INVALID
  await assert.rejects(
    () =>
      env.service.handleWebhook(
        'VIETQR',
        { eventKey: 'ev-bad-1', paymentRef: r1.body.paymentRef, status: 'SUCCESS', amount: 20000 },
        'bad-signature',
        { ip: '10.0.0.5' }
      ),
    (err) => err.status === 401 && err.code === 'INVALID_WEBHOOK_SIGNATURE'
  );
  assert.equal(env.notifications.some((n) => n.verified === false), true);
  assert.equal(env.audits.some((a) => a.action === 'PAYMENT_WEBHOOK_INVALID'), true);

  // Webhook hợp lệ -> cập nhật SUCCESS, ghi ledger_entry PAYMENT_INFLOW, gọi BE 1 với be1PaymentRef gốc!
  const goodPayload = {
    eventKey: 'ev-ok-1',
    paymentRef: r1.body.paymentRef,
    status: 'SUCCESS',
    amount: 20000,
  };
  const goodSig = env.gateway.signWebhook('VIETQR', goodPayload);
  const w1 = await env.service.handleWebhook('VIETQR', goodPayload, goodSig, { requestId: 'req-w1' });
  assert.equal(w1.ok, true);
  assert.equal(w1.replayed, false);
  assert.equal(w1.be1PaymentRef, originalRef);
  assert.equal(env.payments[1].status, 'SUCCESS');
  assert.equal(env.ledgers.length, 1);
  assert.equal(env.ledgers[0].entryType, 'PAYMENT_INFLOW');
  assert.equal(env.ledgers[0].idempotencyKey, `pay-in:${r1.body.paymentRef}`);
  assert.equal(env.be1Calls.length, 1);
  assert.equal(env.be1Calls[0].fn, 'notifyPrintJobPaymentSucceeded');
  assert.equal(env.be1Calls[0].body.paymentRef, originalRef);

  // Trùng eventKey -> replayed: true, không ghi sổ cái hay gọi BE 1 lần 2
  const wDup = await env.service.handleWebhook('VIETQR', goodPayload, goodSig, { requestId: 'req-w2' });
  assert.equal(wDup.replayed, true);
  assert.equal(env.ledgers.length, 1);
  assert.equal(env.be1Calls.length, 1);

  // Sau khi đã SUCCESS -> chặn retry mới -> 409 PAYMENT_ALREADY_SUCCEEDED
  await assert.rejects(
    () =>
      env.service.retryPayment(
        originalRef,
        {},
        { user: { id: ADMIN_ID, isStaff: true, role: 'ADMIN' }, idempotencyKey: 'retry-after-success' }
      ),
    (err) => err.status === 409 && err.code === 'PAYMENT_ALREADY_SUCCEEDED'
  );
});

test('PaymentService (UC-15): Fine payment SQ-05, FAILED notification, và lỗi BE 1 không rollback SUCCESS', async () => {
  const env = createInMemoryPaymentEnv({ be1Behavior: { failSuccessCallback: true } });
  const finePay = await env.service.createPayment(
    { userId: USER_ID, refType: 'FINE', refId: FINE_ID, amount: 30000, provider: 'MOMO' },
    { idempotencyKey: 'fine-1' }
  );

  // BE 1 lỗi khi callback SUCCESS -> payment vẫn SUCCESS, ledger vẫn ghi, ghi audit BE1_PAYMENT_NOTIFY_FAILED
  const sim = await env.service.sandboxSimulate(finePay.body.paymentRef, { status: 'SUCCESS' });
  assert.equal(sim.status, 'SUCCESS');
  assert.equal(env.payments[0].status, 'SUCCESS');
  assert.equal(env.ledgers.length, 1);
  assert.equal(env.be1Calls[0].fn, 'notifyFinePaymentSucceeded');
  assert.equal(env.audits.some((a) => a.action === 'BE1_PAYMENT_NOTIFY_FAILED'), true);

  // Trường hợp FAILED trên PRINT_JOB -> gọi notifyPrintJobPaymentFailed
  const env2 = createInMemoryPaymentEnv();
  const jobPay = await env2.service.createPayment(
    { userId: USER_ID, refType: 'PRINT_JOB', refId: JOB_ID, amount: 10000 },
    { idempotencyKey: 'job-fail-1' }
  );
  const simFail = await env2.service.sandboxSimulate(jobPay.body.paymentRef, { status: 'FAILED' });
  assert.equal(simFail.status, 'FAILED');
  assert.equal(env2.be1Calls[0].fn, 'notifyPrintJobPaymentFailed');
  assert.equal(env2.be1Calls[0].body.paymentRef, jobPay.body.paymentRef);
});

test('Payment routes HTTP: enforce Idempotency-Key, 2FA cho nhân sự retry, trả header Idempotent-Replayed', async () => {
  const env = createInMemoryPaymentEnv();
  const auth = createAuthMiddleware({
    jwtSecret: JWT_SECRET,
    serviceToken: SERVICE_TOKEN,
    staffMfaRequired: true,
  });

  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use(createPaymentRoutes({ config: { isProduction: false }, auth, paymentService: env.service }));
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const nowSec = Math.floor(Date.now() / 1000);

  const readerTok = jwt.sign({ sub: USER_ID, grp: 'STUDENT', typ: 'access' }, JWT_SECRET);
  const adminNoMfa = jwt.sign(
    { sub: ADMIN_ID, role: 'ADMIN', typ: 'access', mfa: false, staff_since: nowSec },
    JWT_SECRET
  );

  try {
    // 1. Thiếu Idempotency-Key -> 400 IDEMPOTENCY_KEY_REQUIRED
    const rMissingKey = await fetch(`${baseUrl}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({ userId: USER_ID, refType: 'PRINT_JOB', refId: JOB_ID, amount: 5000 }),
    });
    assert.equal(rMissingKey.status, 400);
    assert.equal((await rMissingKey.json()).code, 'IDEMPOTENCY_KEY_REQUIRED');

    // 2. Tạo thành công + replay trả header Idempotent-Replayed: true
    const createBody = { userId: USER_ID, refType: 'PRINT_JOB', refId: JOB_ID, amount: 5000 };
    const r1 = await fetch(`${baseUrl}/payments`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'http-pay-1',
      },
      body: JSON.stringify(createBody),
    });
    assert.equal(r1.status, 201);
    const created = await r1.json();

    const r2 = await fetch(`${baseUrl}/payments`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'http-pay-1',
      },
      body: JSON.stringify(createBody),
    });
    assert.equal(r2.status, 201);
    assert.equal(r2.headers.get('idempotent-replayed'), 'true');

    // 3. Nhân sự chưa 2FA gọi retry -> 401 MFA_REQUIRED
    const rNoMfa = await fetch(`${baseUrl}/payments/${created.paymentRef}/retry`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminNoMfa}`,
        'idempotency-key': 'http-retry-mfa',
      },
      body: JSON.stringify({}),
    });
    assert.equal(rNoMfa.status, 401);
    assert.equal((await rNoMfa.json()).code, 'MFA_REQUIRED');

    // 4. Chủ giao dịch gọi retry -> 201
    const rRetry = await fetch(`${baseUrl}/payments/${created.paymentRef}/retry`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${readerTok}`,
        'idempotency-key': 'http-retry-1',
      },
      body: JSON.stringify({ provider: 'VIETQR' }),
    });
    assert.equal(rRetry.status, 201);
    const retried = await rRetry.json();
    assert.equal(retried.be1PaymentRef, created.paymentRef);

    // 5. Webhook giả lập qua HTTP với x-signature
    const whPayload = { eventKey: 'http-wh-1', paymentRef: retried.paymentRef, status: 'SUCCESS', amount: 5000 };
    const sig = env.gateway.signWebhook('VIETQR', whPayload);
    const rWh = await fetch(`${baseUrl}/payments/webhooks/vietqr`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-signature': sig },
      body: JSON.stringify(whPayload),
    });
    assert.equal(rWh.status, 200);
    assert.equal((await rWh.json()).status, 'SUCCESS');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Regression: Webhook trễ nhắm vào attempt1 (EXPIRED) không làm hỏng attempt2 (PENDING) và không gọi BE 1', async () => {
  const env = createInMemoryPaymentEnv();

  // 1. Tạo attempt1 (MOMO) và retry sang attempt2 (VIETQR) -> attempt1 = EXPIRED, attempt2 = PENDING
  const p1 = await env.service.createPayment(
    { userId: USER_ID, refType: 'PRINT_JOB', refId: JOB_ID, amount: 20000, provider: 'MOMO' },
    { idempotencyKey: 'reg-late-init' }
  );
  const attempt1Id = p1.body.paymentRef;

  const r1 = await env.service.retryPayment(
    attempt1Id,
    { provider: 'VIETQR' },
    { user: { id: USER_ID, isStaff: false }, idempotencyKey: 'reg-late-retry' }
  );
  const attempt2Id = r1.body.paymentRef;
  assert.equal(env.payments[0].status, 'EXPIRED');
  assert.equal(env.payments[1].status, 'PENDING');
  assert.equal(env.payments[1].be1PaymentRef, attempt1Id);

  // 2. Webhook SUCCESS trễ nhắm vào attempt1.id -> phải trả status: 'EXPIRED', attempt2 vẫn PENDING, không gọi BE 1
  const lateSuccessPayload = {
    eventKey: 'late-ev-success',
    paymentRef: attempt1Id,
    status: 'SUCCESS',
    amount: 20000,
  };
  const lateSuccessSig = env.gateway.signWebhook('MOMO', lateSuccessPayload);
  const resSuccess = await env.service.handleWebhook('MOMO', lateSuccessPayload, lateSuccessSig);
  assert.equal(resSuccess.status, 'EXPIRED');
  assert.equal(resSuccess.paymentRef, attempt1Id);
  assert.equal(env.payments[1].status, 'PENDING');
  assert.equal(env.ledgers.length, 0);
  assert.equal(env.be1Calls.length, 0);

  // 3. Webhook FAILED trễ nhắm vào attempt1.id -> phải trả status: 'EXPIRED', attempt2 vẫn PENDING, không gọi BE 1
  const lateFailPayload = {
    eventKey: 'late-ev-fail',
    paymentRef: attempt1Id,
    status: 'FAILED',
  };
  const lateFailSig = env.gateway.signWebhook('MOMO', lateFailPayload);
  const resFail = await env.service.handleWebhook('MOMO', lateFailPayload, lateFailSig);
  assert.equal(resFail.status, 'EXPIRED');
  assert.equal(resFail.paymentRef, attempt1Id);
  assert.equal(env.payments[1].status, 'PENDING');
  assert.equal(env.be1Calls.length, 0);

  // 4. Kiểm tra advisory xact lock đã được gọi cho createPayment và retryPayment
  assert.equal(env.advisoryLocks.includes('POST:/payments:reg-late-init'), true);
  assert.equal(env.advisoryLocks.includes('POST:/payments/retry:reg-late-retry'), true);

  // 5. Webhook đúng nhắm vào attempt2Id vẫn thành công bình thường và báo BE 1 với be1PaymentRef = attempt1Id
  const okPayload = {
    eventKey: 'attempt2-ev-success',
    paymentRef: attempt2Id,
    status: 'SUCCESS',
    amount: 20000,
  };
  const okSig = env.gateway.signWebhook('VIETQR', okPayload);
  const resOk = await env.service.handleWebhook('VIETQR', okPayload, okSig);
  assert.equal(resOk.status, 'SUCCESS');
  assert.equal(env.payments[1].status, 'SUCCESS');
  assert.equal(env.be1Calls.length, 1);
  assert.equal(env.be1Calls[0].body.paymentRef, attempt1Id);
});

test('paymentRepo: unit tests đầy đủ với mock PostgreSQL client và mapping lỗi 23505', async () => {
  const { paymentRepo } = await import('../data/paymentRepo.js');

  const sampleRow = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    user_id: USER_ID,
    job_id: JOB_ID,
    fine_id: null,
    provider: 'MOMO',
    amount: '15000',
    status: 'PENDING',
    idempotency_key: 'idem-repo-1',
    provider_ref: 'MOMO-123',
    be1_payment_ref: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    parent_payment_id: null,
    pay_url: 'https://test-payment.momo.vn/pay/MOMO-123',
    qr_content: '000201SMARTLIB',
    expires_at: new Date('2026-06-01T00:15:00Z'),
    description: 'In tài liệu',
    provider_payload: { sandbox: true },
    paid_at: null,
    created_at: new Date('2026-06-01T00:00:00Z'),
    updated_at: new Date('2026-06-01T00:00:00Z'),
  };

  function makeMockClient(rows = [sampleRow], countTotal = 1) {
    const calls = [];
    return {
      calls,
      async query(sql, params = []) {
        calls.push({ sql, params });
        if (sql.includes('COUNT(*)::int AS total')) {
          return { rowCount: 1, rows: [{ total: countTotal }] };
        }
        return { rowCount: rows.length, rows };
      },
    };
  }

  // 1. Lookup methods + mapPaymentRow(null)
  const emptyClient = makeMockClient([]);
  assert.equal(await paymentRepo.findByRef('missing', emptyClient), null);
  assert.equal(await paymentRepo.findByRefForUpdate('missing', emptyClient), null);
  assert.equal(await paymentRepo.findAttemptByRef('missing', emptyClient), null);
  assert.equal(await paymentRepo.findAttemptByRefForUpdate('missing', emptyClient), null);

  const hitClient = makeMockClient([sampleRow]);
  const byRef = await paymentRepo.findByRef(sampleRow.id, hitClient);
  assert.equal(byRef.amount, 15000);
  assert.match(hitClient.calls[0].sql, /be1_payment_ref = \$1/);

  const attemptByRef = await paymentRepo.findAttemptByRef(sampleRow.id, hitClient);
  assert.equal(attemptByRef.id, sampleRow.id);
  assert.doesNotMatch(hitClient.calls[1].sql, /be1_payment_ref/);

  const attemptForUpd = await paymentRepo.findAttemptByRefForUpdate(sampleRow.provider_ref, hitClient);
  assert.equal(attemptForUpd.providerRef, 'MOMO-123');
  assert.match(hitClient.calls[2].sql, /FOR UPDATE/);
  assert.doesNotMatch(hitClient.calls[2].sql, /be1_payment_ref/);

  assert.equal((await paymentRepo.findByRefForUpdate(sampleRow.id, hitClient)).id, sampleRow.id);

  // 2. Target lookups & expiry helpers (jobId, fineId, neither)
  assert.equal((await paymentRepo.findSuccessByTarget({ jobId: JOB_ID }, hitClient)).id, sampleRow.id);
  assert.equal((await paymentRepo.findSuccessByTarget({ fineId: FINE_ID }, hitClient)).id, sampleRow.id);
  assert.equal(await paymentRepo.findSuccessByTarget({}, hitClient), null);

  assert.equal((await paymentRepo.findPendingByTargetForUpdate({ jobId: JOB_ID }, hitClient)).id, sampleRow.id);
  assert.equal((await paymentRepo.findPendingByTargetForUpdate({ fineId: FINE_ID }, hitClient)).id, sampleRow.id);
  assert.equal(await paymentRepo.findPendingByTargetForUpdate({}, hitClient), null);

  assert.equal((await paymentRepo.expirePendingByTarget({ jobId: JOB_ID }, hitClient)).length, 1);
  assert.equal((await paymentRepo.expirePendingByTarget({ fineId: FINE_ID }, hitClient)).length, 1);
  assert.deepEqual(await paymentRepo.expirePendingByTarget({}, hitClient), []);

  assert.equal((await paymentRepo.expirePaymentById(sampleRow.id, hitClient)).id, sampleRow.id);

  // 3. insertPayment + 23505 constraint error mapping
  const inserted = await paymentRepo.insertPayment(
    {
      id: sampleRow.id,
      userId: USER_ID,
      jobId: JOB_ID,
      provider: 'MOMO',
      amount: 15000,
      status: 'PENDING',
      idempotencyKey: 'k1',
      providerPayload: { ok: true },
    },
    hitClient
  );
  assert.equal(inserted.id, sampleRow.id);

  for (const [constraint, expectedCode] of [
    ['uq_payment_job_success', 'PAYMENT_ALREADY_SUCCEEDED'],
    ['uq_payment_fine_success', 'PAYMENT_ALREADY_SUCCEEDED'],
    ['uq_payment_job_pending', 'PAYMENT_PENDING_EXISTS'],
    ['uq_payment_fine_pending', 'PAYMENT_PENDING_EXISTS'],
  ]) {
    const errClient = {
      async query() {
        const e = new Error('dup');
        e.code = '23505';
        e.constraint = constraint;
        throw e;
      },
    };
    await assert.rejects(
      () => paymentRepo.insertPayment({ id: sampleRow.id, provider: 'MOMO', amount: 1000, status: 'PENDING', idempotencyKey: 'k' }, errClient),
      (err) => err.status === 409 && err.code === expectedCode
    );
  }

  const otherErrClient = {
    async query() {
      const e = new Error('db error');
      e.code = '40001';
      throw e;
    },
  };
  await assert.rejects(
    () => paymentRepo.insertPayment({ id: sampleRow.id, provider: 'MOMO', amount: 1000, status: 'PENDING', idempotencyKey: 'k' }, otherErrClient),
    (err) => err.code === '40001'
  );

  const errClient2 = {
    async query() {
      const e = new Error('other 23505');
      e.code = '23505';
      throw e;
    },
  };
  await assert.rejects(
    () => paymentRepo.insertPayment({ id: sampleRow.id, provider: 'MOMO', amount: 1000, status: 'PENDING', idempotencyKey: 'k' }, errClient2),
    (err) => err.code === '23505'
  );

  // Full nullish row mapping + null providerPayload in markSuccessAtomic + empty list pagination
  const nullishRow = {
    id: sampleRow.id,
    provider: 'MOMO',
    amount: '500',
    status: 'EXPIRED',
    idempotency_key: 'k-null',
  };
  const nullishClient = makeMockClient([nullishRow], 0);
  const mappedNullish = await paymentRepo.findByRef(sampleRow.id, nullishClient);
  assert.equal(mappedNullish.userId, null);
  assert.equal(mappedNullish.expiresAt, null);
  assert.equal(mappedNullish.createdAt, null);
  assert.equal((await paymentRepo.markSuccessAtomic(sampleRow.id, null, hitClient)).id, sampleRow.id);
  const emptyPage = await paymentRepo.list({}, makeMockClient([], 0));
  assert.equal(emptyPage.pagination.totalPages, 1);

  // 4. countAttemptsByTarget, markSuccessAtomic, markFailedAtomic, insertNotification, insertInflowLedger
  const countClient = {
    async query() {
      return { rowCount: 1, rows: [{ total: 3 }] };
    },
  };
  assert.equal(await paymentRepo.countAttemptsByTarget({ jobId: JOB_ID }, countClient), 3);
  assert.equal(await paymentRepo.countAttemptsByTarget({ fineId: FINE_ID }, countClient), 3);
  assert.equal(await paymentRepo.countAttemptsByTarget({}, countClient), 1);

  assert.equal((await paymentRepo.markSuccessAtomic(sampleRow.id, { status: 'SUCCESS' }, hitClient)).id, sampleRow.id);
  assert.equal((await paymentRepo.markFailedAtomic(sampleRow.id, 'FAILED', null, hitClient)).id, sampleRow.id);

  assert.ok(await paymentRepo.insertNotification({ paymentId: sampleRow.id, eventKey: 'ev1', verified: true }, hitClient));
  assert.equal(await paymentRepo.insertNotification({ paymentId: sampleRow.id, eventKey: 'ev1', verified: true }, emptyClient), null);

  assert.ok(await paymentRepo.insertInflowLedger({ paymentId: sampleRow.id, amount: 15000, idempotencyKey: 'le1' }, hitClient));
  assert.equal(await paymentRepo.insertInflowLedger({ paymentId: sampleRow.id, amount: 15000, idempotencyKey: 'le1' }, emptyClient), null);

  // 5. list with all filters and without filters
  const listClient = makeMockClient([sampleRow], 2);
  const filtered = await paymentRepo.list(
    { userId: USER_ID, jobId: JOB_ID, fineId: FINE_ID, status: 'PENDING', provider: 'MOMO', page: 1, pageSize: 10 },
    listClient
  );
  assert.equal(filtered.items.length, 1);
  assert.equal(filtered.pagination.total, 2);
  assert.match(listClient.calls[0].sql, /user_id = \$1 AND job_id = \$2 AND fine_id = \$3 AND status = \$4 AND provider = \$5/);

  const unfiltered = await paymentRepo.list({}, listClient);
  assert.equal(unfiltered.items.length, 1);
});

test('PaymentService & Routes: phủ đủ nhánh getPayment, listPayments, retryPayment (404/replay/direct SUCCESS/unmatched), webhook 404/422, _notifyBe1Failed error & sandboxSimulate', async () => {
  const env = createInMemoryPaymentEnv();
  const created = await env.service.createPayment(
    { userId: USER_ID, refType: 'PRINT_JOB', refId: JOB_ID, amount: 12000 },
    { idempotencyKey: 'cov-init-1' }
  );
  const payId = created.body.paymentRef;

  // getPayment: 404, 403 khác chủ, 200 chủ / staff / internal
  await assert.rejects(
    () => env.service.getPayment('missing-ref', { isInternalService: true }),
    (err) => err.status === 404 && err.code === 'PAYMENT_NOT_FOUND'
  );
  await assert.rejects(
    () => env.service.getPayment(payId, { user: { id: OTHER_USER_ID, isStaff: false } }),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );
  assert.equal((await env.service.getPayment(payId, { user: { id: USER_ID, isStaff: false } })).id, payId);
  assert.equal((await env.service.getPayment(payId, { user: { id: ADMIN_ID, isStaff: true, role: 'ADMIN' } })).id, payId);

  // listPayments: không user -> 401; non-staff bị ép userId; staff thấy tất cả
  await assert.rejects(
    () => env.service.listPayments({}, { user: null, isInternalService: false }),
    (err) => err.status === 401 && err.code === 'UNAUTHORIZED'
  );
  const readerList = await env.service.listPayments({ userId: OTHER_USER_ID }, { user: { id: USER_ID, isStaff: false } });
  assert.equal(readerList.items.length, 1);
  assert.equal(readerList.items[0].userId, USER_ID);
  const staffList = await env.service.listPayments({}, { user: { id: ADMIN_ID, isStaff: true, role: 'ADMIN' } });
  assert.equal(staffList.items.length, 1);

  // retryPayment: 404 khi không tìm thấy, replay idempotency, direct target.status === 'SUCCESS', và unmatched payment
  await assert.rejects(
    () => env.service.retryPayment('not-found', {}, { isInternalService: true, idempotencyKey: 'r-404' }),
    (err) => err.status === 404 && err.code === 'PAYMENT_NOT_FOUND'
  );

  const retry1 = await env.service.retryPayment(payId, {}, { isInternalService: true, idempotencyKey: 'r-idem-1' });
  const retryReplay = await env.service.retryPayment(payId, {}, { isInternalService: true, idempotencyKey: 'r-idem-1' });
  assert.equal(retryReplay.replayed, true);
  assert.equal(retryReplay.body.paymentRef, retry1.body.paymentRef);

  // Unmatched PENDING payment (no jobId/fineId)
  const unmatchedId = '77777777-7777-4777-8777-777777777701';
  env.payments.push({
    id: unmatchedId,
    userId: USER_ID,
    jobId: null,
    fineId: null,
    provider: 'MOMO',
    amount: 9000,
    status: 'PENDING',
    idempotencyKey: 'unmatched-1',
    providerRef: 'MOMO-UNMATCHED',
    be1PaymentRef: unmatchedId,
    createdAt: new Date().toISOString(),
  });
  const unmatchedRetry = await env.service.retryPayment(unmatchedId, {}, { isInternalService: true, idempotencyKey: 'r-unmatched' });
  assert.equal(env.payments.find((p) => p.id === unmatchedId).status, 'EXPIRED');
  assert.equal(unmatchedRetry.body.attempt, 1);

  // Webhook 404 và 422 PAYMENT_AMOUNT_MISMATCH
  const whMissing = { eventKey: 'ev-404', paymentRef: 'no-such-pay', status: 'SUCCESS', amount: 12000 };
  await assert.rejects(
    () => env.service.handleWebhook('MOMO', whMissing, env.gateway.signWebhook('MOMO', whMissing)),
    (err) => err.status === 404 && err.code === 'PAYMENT_NOT_FOUND'
  );

  const whMismatch = { eventKey: 'ev-422', paymentRef: retry1.body.paymentRef, status: 'SUCCESS', amount: 99999 };
  await assert.rejects(
    () => env.service.handleWebhook('MOMO', whMismatch, env.gateway.signWebhook('MOMO', whMismatch)),
    (err) => err.status === 422 && err.code === 'PAYMENT_AMOUNT_MISMATCH'
  );

  // Direct SUCCESS payment retry -> 409 PAYMENT_ALREADY_SUCCEEDED (hits target.status === 'SUCCESS')
  await env.service.sandboxSimulate(retry1.body.paymentRef, { status: 'SUCCESS', eventKey: 'ev-ok-direct' });
  await assert.rejects(
    () => env.service.retryPayment(retry1.body.paymentRef, {}, { isInternalService: true, idempotencyKey: 'r-direct-succ' }),
    (err) => err.status === 409 && err.code === 'PAYMENT_ALREADY_SUCCEEDED'
  );

  // createPayment khi job đã SUCCESS -> 409 PAYMENT_ALREADY_SUCCEEDED
  await assert.rejects(
    () =>
      env.service.createPayment(
        { userId: USER_ID, refType: 'PRINT_JOB', refId: JOB_ID, amount: 12000 },
        { idempotencyKey: 'cov-after-success' }
      ),
    (err) => err.status === 409 && err.code === 'PAYMENT_ALREADY_SUCCEEDED'
  );

  // Invalid signature khi insertNotification lỗi không làm che 401 INVALID_WEBHOOK_SIGNATURE
  const errNotifService = createPaymentService({
    paymentRepo: {
      ...env.service.paymentRepo,
      async findAttemptByRef() {
        throw new Error('transient read error');
      },
    },
    gateway: env.gateway,
    be1Client: {},
    auditService: env.service.auditService,
    config: { isProduction: false },
    runInTx: env.service.runInTx,
  });
  await assert.rejects(
    () => errNotifService.handleWebhook('MOMO', { eventKey: 'ev-x', paymentRef: payId, status: 'SUCCESS' }, 'bad'),
    (err) => err.status === 401 && err.code === 'INVALID_WEBHOOK_SIGNATURE'
  );

  // sandboxSimulate: 403 when isProduction=true, 404 when missing, and _notifyBe1Failed error handling
  const prodService = createPaymentService({
    paymentRepo: env.service.paymentRepo,
    gateway: env.gateway,
    be1Client: {
      async notifyPrintJobPaymentFailed() {
        throw new Error('BE1 timeout');
      },
    },
    auditService: env.service.auditService,
    config: { isProduction: true },
    runInTx: env.service.runInTx,
  });
  await assert.rejects(
    () => prodService.sandboxSimulate(payId, { status: 'SUCCESS' }),
    (err) => err.status === 403 && err.code === 'SANDBOX_DISABLED'
  );

  await assert.rejects(
    () => env.service.sandboxSimulate('missing-sim', { status: 'SUCCESS' }),
    (err) => err.status === 404 && err.code === 'PAYMENT_NOT_FOUND'
  );

  // _notifyBe1Failed catches BE 1 error cleanly
  const failNotifyEnv = createInMemoryPaymentEnv();
  const failService = createPaymentService({
    paymentRepo: failNotifyEnv.service.paymentRepo,
    gateway: failNotifyEnv.gateway,
    be1Client: {
      async notifyPrintJobPaymentFailed() {
        throw new AppError(503, 'BE1_DOWN', 'BE 1 down');
      },
    },
    auditService: {
      async record(entry) {
        failNotifyEnv.audits.push(entry);
        return entry;
      },
    },
    config: { isProduction: false },
    runInTx: failNotifyEnv.service.runInTx,
  });
  const fp = await failService.createPayment(
    { userId: USER_ID, refType: 'PRINT_JOB', refId: JOB_ID, amount: 8000 },
    { idempotencyKey: 'fail-cb-1' }
  );
  const simFailRes = await failService.sandboxSimulate(fp.body.paymentRef, { status: 'FAILED' });
  assert.equal(simFailRes.status, 'FAILED');
  assert.equal(failNotifyEnv.audits.some((a) => a.action === 'BE1_PAYMENT_NOTIFY_FAILED'), true);

  // HTTP routes: GET /payments, GET /payments/:paymentRef, POST /payments/webhooks/momo, POST /payments/:paymentRef/sandbox-simulate
  const auth = createAuthMiddleware({ jwtSecret: JWT_SECRET, serviceToken: SERVICE_TOKEN, staffMfaRequired: true });
  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use(createPaymentRoutes({ config: { isProduction: false }, auth, paymentService: env.service }));
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const readerTok = jwt.sign({ sub: USER_ID, grp: 'STUDENT', typ: 'access' }, JWT_SECRET);
  const nowSec = Math.floor(Date.now() / 1000);
  const adminTok = jwt.sign(
    { sub: ADMIN_ID, role: 'ADMIN', typ: 'access', mfa: true, staff_since: nowSec },
    JWT_SECRET
  );

  // Kiểm tra tạo router mặc định (không truyền paymentService) vẫn khởi tạo hợp lệ
  const defaultRouter = createPaymentRoutes({ config: { isProduction: true }, auth, be1Client: {}, auditService: {} });
  assert.ok(defaultRouter);

  try {
    const rUnauth = await fetch(`${baseUrl}/payments`);
    assert.equal(rUnauth.status, 401);

    const rStaffList = await fetch(`${baseUrl}/payments`, { headers: { authorization: `Bearer ${adminTok}` } });
    assert.equal(rStaffList.status, 200);

    const rList = await fetch(`${baseUrl}/payments`, { headers: { authorization: `Bearer ${readerTok}` } });
    assert.equal(rList.status, 200);
    assert.ok((await rList.json()).items.length >= 1);

    const rGet = await fetch(`${baseUrl}/payments/${retry1.body.paymentRef}`, {
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    assert.equal(rGet.status, 200);
    assert.equal((await rGet.json()).status, 'SUCCESS');

    const momoPayload = { eventKey: 'http-momo-1', paymentRef: unmatchedRetry.body.paymentRef, status: 'SUCCESS', amount: 9000 };
    const rMomo = await fetch(`${baseUrl}/payments/webhooks/momo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-signature': env.gateway.signWebhook('MOMO', momoPayload) },
      body: JSON.stringify(momoPayload),
    });
    assert.equal(rMomo.status, 200);

    const rSim = await fetch(`${baseUrl}/payments/${retry1.body.paymentRef}/sandbox-simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({ status: 'SUCCESS', eventKey: 'http-sim-replayed' }),
    });
    assert.equal(rSim.status, 200);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
