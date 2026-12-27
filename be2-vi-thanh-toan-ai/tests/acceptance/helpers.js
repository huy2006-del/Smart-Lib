import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import pg from 'pg';

import { createAppW2 } from '../../src/app.w2.js';
import { loadConfig } from '../../src/core/config.js';
import { closeDb, getDb, initDb } from '../../src/core/db.js';
import { createSandboxGateway } from '../../src/02-cong-thanh-toan/domain/providers/sandboxGateway.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'migrations');
const MIGRATION_LOCK_ID = 702001;

export const DEFAULT_TEST_DATABASE_URL =
  'postgresql://smartlib_be2:doi-mat-khau-postgres-be2@localhost:5433/smartlib_be2';

export const TEST_JWT_SECRET =
  process.env.JWT_SECRET || 'acceptance-test-jwt-secret-key-32chars!';
export const TEST_SERVICE_TOKEN =
  process.env.SERVICE_TOKEN || 'acceptance-test-service-token-12345';

export const SEED_IDS = Object.freeze({
  CAMPUS_CS1: '11111111-1111-4111-8111-111111111101',
  PRICE_TABLE_V1: '22222222-2222-4222-8222-222222222201',
  AGENT_CS1: '33333333-3333-4333-8333-333333333301',
  PRINTER_1: '44444444-4444-4444-8444-444444444401',
  PRINTER_2: '44444444-4444-4444-8444-444444444402',
});

export function getTestDatabaseUrl() {
  return process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || DEFAULT_TEST_DATABASE_URL;
}

let schemaReadyPromise = null;
let activeContextCount = 0;

/**
 * Chạy migration (001..006) + seed mẫu một cách idempotent với pg_advisory_lock(702001).
 */
export async function ensureSchemaAndSeed(databaseUrl = getTestDatabaseUrl()) {
  if (schemaReadyPromise) return schemaReadyPromise;

  schemaReadyPromise = (async () => {
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);

      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version    text        PRIMARY KEY,
          applied_at timestamptz NOT NULL DEFAULT now()
        );
      `);

      const appliedRes = await client.query('SELECT version FROM schema_migrations');
      const applied = new Set(appliedRes.rows.map((r) => r.version));

      const files = fs
        .readdirSync(MIGRATIONS_DIR)
        .filter((f) => f.endsWith('.sql'))
        .sort();

      for (const file of files) {
        if (applied.has(file)) continue;
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        }
      }

      // Seed dữ liệu mẫu idempotent khớp scripts/seed.js
      await client.query('BEGIN');
      try {
        await client.query(
          `INSERT INTO price_table (id, version, valid_from, valid_to)
           VALUES ($1, 'v1.0-default', '2026-01-01T00:00:00+07:00', NULL)
           ON CONFLICT (version) DO NOTHING`,
          [SEED_IDS.PRICE_TABLE_V1]
        );

        const groups = ['STUDENT', 'LECTURER', 'STAFF'];
        const sizes = ['A4', 'A3'];
        const colors = [false, true];
        const sidesList = [1, 2];

        for (const group of groups) {
          for (const size of sizes) {
            for (const color of colors) {
              for (const sides of sidesList) {
                let unit = color ? 2000 : 500;
                if (size === 'A3') unit *= 2;
                if (sides === 2) unit = Math.round(unit * 1.5);
                if (group !== 'STUDENT') unit = Math.round(unit * 1.2);
                await client.query(
                  `INSERT INTO price_rule (table_id, reader_group, paper_size, color, sides, unit_price)
                   VALUES ($1, $2, $3, $4, $5, $6)
                   ON CONFLICT (table_id, reader_group, paper_size, color, sides) DO NOTHING`,
                  [SEED_IDS.PRICE_TABLE_V1, group, size, color, sides, unit]
                );
              }
            }
          }
        }

        await client.query(
          `INSERT INTO site_agent (id, campus_id, version, last_seen, online)
           VALUES ($1, $2, '1.0.0-mock', now(), true)
           ON CONFLICT (id) DO NOTHING`,
          [SEED_IDS.AGENT_CS1, SEED_IDS.CAMPUS_CS1]
        );

        await client.query(
          `INSERT INTO printer (id, agent_id, qr_code, name, status, supports_color, supports_a3)
           VALUES
             ($1, $3, 'SLP1.CS1-T1-01', 'Tầng 1 · Máy 01', 'READY', true, true),
             ($2, $3, 'SLP1.CS1-T2-02', 'Tầng 2 · Máy 02 (đen trắng)', 'READY', false, false)
           ON CONFLICT (qr_code) DO NOTHING`,
          [SEED_IDS.PRINTER_1, SEED_IDS.PRINTER_2, SEED_IDS.AGENT_CS1]
        );

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => {});
      await client.end();
    }
  })().catch((err) => {
    schemaReadyPromise = null;
    throw err;
  });

  return schemaReadyPromise;
}

/**
 * JWT Helpers khớp 100% BE 1 `app/core/bao_mat.py` & BE 2 `src/core/middleware/auth.js`.
 */
export function signStudentToken({
  id = crypto.randomUUID(),
  group = 'STUDENT',
  ver = 1,
  expiresIn = '1h',
  secret = TEST_JWT_SECRET,
} = {}) {
  return jwt.sign(
    {
      sub: id,
      grp: group,
      typ: 'access',
      ver,
    },
    secret,
    { expiresIn }
  );
}

export function signStaffToken({
  id = crypto.randomUUID(),
  role = 'ADMIN',
  mfa = true,
  campusIds = [],
  networks = [],
  ver = 1,
  staffSinceOffsetSec = -60,
  status = 'ACTIVE',
  expiresIn = '2h',
  secret = TEST_JWT_SECRET,
} = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: id,
      grp: 'STAFF',
      typ: 'access',
      role,
      cps: campusIds,
      nets: networks,
      mfa,
      ver,
      status,
      staff_since: nowSec + staffSinceOffsetSec,
    },
    secret,
    { expiresIn }
  );
}

export function signRefreshToken({
  id = crypto.randomUUID(),
  role = 'ADMIN',
  mfa = true,
  expiresIn = '12h',
  secret = TEST_JWT_SECRET,
} = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: id,
      grp: 'STAFF',
      typ: 'refresh',
      role,
      mfa,
      ver: 1,
      staff_since: nowSec - 60,
    },
    secret,
    { expiresIn }
  );
}

export function signExpiredStaffToken({
  id = crypto.randomUUID(),
  role = 'ADMIN',
  mfa = true,
  ttlHoursOver = 13,
  secret = TEST_JWT_SECRET,
} = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: id,
      grp: 'STAFF',
      typ: 'access',
      role,
      cps: [],
      nets: [],
      mfa,
      ver: 1,
      staff_since: nowSec - ttlHoursOver * 3600,
    },
    secret,
    { expiresIn: '2h' }
  );
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        return resolve(JSON.parse(raw));
      } catch {
        return resolve({ raw });
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body ?? {});
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(json),
  });
  res.end(json);
}

/**
 * Mock BE 1 HTTP Server thật bằng `node:http`, cài đặt đủ 8 endpoint `/internal/*`:
 *  1. GET  /internal/users/:id
 *  2. GET  /internal/print-jobs/:id
 *  3. POST /internal/payments/print-jobs/:id/succeeded
 *  4. POST /internal/payments/print-jobs/:id/failed
 *  5. POST /internal/payments/fines/:id/succeeded
 *  6. GET  /internal/print-jobs/:id/refund-check
 *  7. POST /internal/print-jobs/:id/refunds
 *  8. POST /internal/print-jobs/events
 */
export async function createMockBe1Server({ serviceToken = TEST_SERVICE_TOKEN } = {}) {
  const state = {
    users: new Map(),
    jobs: new Map(),
    fines: new Map(),
    adminIds: new Set(),
    refundChecks: new Map(),
    refundIdempotency: new Map(),
    recordedRefunds: [],
    receivedEvents: [],
    seenEventIds: new Set(),
    calls: [],
    failNextRefund: false,
    failRefundError: null,
    failPaymentCallback: false,
  };

  function getCalls(method, pathPrefix) {
    return state.calls.filter(
      (c) => (!method || c.method === method) && (!pathPrefix || c.path.startsWith(pathPrefix))
    );
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;
    const method = req.method || 'GET';

    const token = req.headers['x-service-token'];
    if (!token || token !== serviceToken) {
      return sendJson(res, 401, { code: 'UNAUTHORIZED', message: 'Sai token dịch vụ' });
    }

    const body = method === 'GET' || method === 'HEAD' ? undefined : await readJsonBody(req);
    state.calls.push({
      method,
      path: pathname,
      query: Object.fromEntries(reqUrl.searchParams.entries()),
      headers: {
        'idempotency-key': req.headers['idempotency-key'] || null,
        'x-request-id': req.headers['x-request-id'] || null,
      },
      body,
      timestamp: new Date().toISOString(),
    });

    // 1. GET /internal/users/:id
    let m = pathname.match(/^\/internal\/users\/([^/]+)$/);
    if (method === 'GET' && m) {
      const userId = decodeURIComponent(m[1]);
      const user = state.users.get(userId) || {
        id: userId,
        student_code: 'SV-TEST-01',
        email: 'reader@uth.edu.vn',
        full_name: 'Bạn đọc Test',
        user_group: 'STUDENT',
        status: 'ACTIVE',
        home_campus_id: SEED_IDS.CAMPUS_CS1,
      };
      if (user.notFound) {
        return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Không tìm thấy người dùng' });
      }
      return sendJson(res, 200, user);
    }

    // 2. GET /internal/print-jobs/:id
    m = pathname.match(/^\/internal\/print-jobs\/([^/]+)$/);
    if (method === 'GET' && m) {
      const jobId = decodeURIComponent(m[1]);
      const job = state.jobs.get(jobId);
      if (!job) {
        return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Không tìm thấy lệnh in' });
      }
      return sendJson(res, 200, {
        ...job,
        events: job.events || [],
      });
    }

    // 3. POST /internal/payments/print-jobs/:id/succeeded
    m = pathname.match(/^\/internal\/payments\/print-jobs\/([^/]+)\/succeeded$/);
    if (method === 'POST' && m) {
      if (state.failPaymentCallback) {
        return sendJson(res, 503, { code: 'BE1_TEMP_UNAVAILABLE', message: 'BE 1 đang bảo trì tạm thời' });
      }
      const jobId = decodeURIComponent(m[1]);
      const job = state.jobs.get(jobId);
      if (job) {
        if (job.payment_ref && job.payment_ref !== body.payment_ref) {
          return sendJson(res, 409, {
            code: 'PAYMENT_REF_MISMATCH',
            message: 'Mã thanh toán không khớp lệnh in',
          });
        }
        if (job.amount_held !== undefined && Number(body.amount) !== Number(job.amount_held)) {
          return sendJson(res, 422, {
            code: 'PAYMENT_AMOUNT_MISMATCH',
            message: 'Số tiền nhận khác số tiền lệnh',
          });
        }
        job.payment_ref = body.payment_ref;
        job.amount_paid = Number(body.amount);
        job.status = 'HELD';
      }
      return sendJson(res, 200, {
        id: jobId,
        status: 'HELD',
        payment_ref: body.payment_ref,
        amount_paid: body.amount,
      });
    }

    // 4. POST /internal/payments/print-jobs/:id/failed
    m = pathname.match(/^\/internal\/payments\/print-jobs\/([^/]+)\/failed$/);
    if (method === 'POST' && m) {
      const jobId = decodeURIComponent(m[1]);
      const job = state.jobs.get(jobId);
      if (job) {
        if (job.payment_ref && job.payment_ref !== body.payment_ref) {
          return sendJson(res, 409, {
            code: 'PAYMENT_REF_MISMATCH',
            message: 'Mã thanh toán không khớp lệnh in',
          });
        }
        job.status = 'CANCELLED';
        job.status_reason = 'PAYMENT_FAILED';
      }
      return sendJson(res, 200, {
        id: jobId,
        status: 'CANCELLED',
        status_reason: 'PAYMENT_FAILED',
        payment_ref: body.payment_ref,
      });
    }

    // 5. POST /internal/payments/fines/:id/succeeded
    m = pathname.match(/^\/internal\/payments\/fines\/([^/]+)\/succeeded$/);
    if (method === 'POST' && m) {
      const fineId = decodeURIComponent(m[1]);
      const fine = state.fines.get(fineId);
      if (fine) {
        fine.status = 'PAID';
        fine.payment_ref = body.payment_ref;
        fine.amount_paid = Number(body.amount);
      }
      return sendJson(res, 200, {
        id: fineId,
        status: 'PAID',
        payment_ref: body.payment_ref,
        amount: body.amount,
      });
    }

    // 6. GET /internal/print-jobs/:id/refund-check
    m = pathname.match(/^\/internal\/print-jobs\/([^/]+)\/refund-check$/);
    if (method === 'GET' && m) {
      const jobId = decodeURIComponent(m[1]);
      const requestedBy = reqUrl.searchParams.get('requested_by') || '';
      const rawAmount = reqUrl.searchParams.get('amount');
      const requestedAmount = rawAmount !== null ? Number(rawAmount) : null;

      const customHandler = state.refundChecks.get(jobId);
      if (typeof customHandler === 'function') {
        const out = await customHandler({ jobId, requestedBy, amount: requestedAmount });
        return sendJson(res, out.status || 200, out.body || out);
      }
      if (customHandler && typeof customHandler === 'object') {
        return sendJson(res, customHandler.status || 200, customHandler.body || customHandler);
      }

      const job = state.jobs.get(jobId);
      if (!job) {
        return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Không tìm thấy lệnh in' });
      }

      if (job.user_id && String(job.user_id) === String(requestedBy)) {
        if (job.selfRefundMode === 'REASONS_200') {
          return sendJson(res, 200, {
            job_id: jobId,
            max_amount: job.amount_captured ?? job.amount_paid ?? 0,
            amount: requestedAmount ?? job.amount_captured ?? 0,
            free_sheets: job.free_sheets_used ?? 0,
            has_error_log: Boolean(job.has_error_log ?? true),
            events: job.events || [],
            allowed_for_librarian: false,
            requires_admin: false,
            reasons: ['SELF_REFUND'],
          });
        }
        return sendJson(res, 403, {
          code: 'SELF_REFUND',
          message: 'Không được tự hoàn tiền cho chính mình',
          details: { reasons: ['SELF_REFUND'] },
        });
      }

      const maxAmount = Number(job.amount_captured ?? job.amount_paid ?? 0);
      const effectiveAmount = requestedAmount !== null ? requestedAmount : maxAmount;
      const reasons = [];

      if (job.refunded) reasons.push('REFUND_ALREADY_DONE');
      if (job.status && !['COMPLETED', 'PARTIAL'].includes(job.status)) reasons.push('JOB_NOT_FINISHED');
      if (effectiveAmount > maxAmount) reasons.push('REFUND_EXCEEDS_JOB');

      const hasErrorLog = job.has_error_log !== undefined ? Boolean(job.has_error_log) : true;
      if (!hasErrorLog) reasons.push('NEEDS_ADMIN_NO_ERROR_LOG');
      if (job.reader_30d_exceeded) reasons.push('NEEDS_ADMIN_READER_LIMIT');

      const requiresAdmin =
        reasons.includes('NEEDS_ADMIN_NO_ERROR_LOG') || reasons.includes('NEEDS_ADMIN_READER_LIMIT');

      return sendJson(res, 200, {
        job_id: jobId,
        max_amount: maxAmount,
        amount: effectiveAmount,
        free_sheets: job.free_refunded ? 0 : Number(job.free_sheets_used ?? 0),
        has_error_log: hasErrorLog,
        events: job.events || [],
        reader_30d: job.reader_30d || {
          count: job.reader_30d_exceeded ? 3 : 0,
          total: job.reader_30d_exceeded ? 120000 : 0,
          limit_count: 3,
          limit_amount: 100000,
        },
        allowed_for_librarian: reasons.length === 0,
        requires_admin: requiresAdmin,
        reasons,
      });
    }

    // 7. POST /internal/print-jobs/:id/refunds
    m = pathname.match(/^\/internal\/print-jobs\/([^/]+)\/refunds$/);
    if (method === 'POST' && m) {
      const jobId = decodeURIComponent(m[1]);
      if (state.failNextRefund) {
        state.failNextRefund = false;
        return sendJson(res, 503, { code: 'BE1_UNAVAILABLE', message: 'BE 1 lỗi tạm thời khi ghi nhận hoàn tiền' });
      }
      if (state.failRefundError) {
        return sendJson(res, state.failRefundError.status || 503, state.failRefundError.body || {
          code: 'BE1_UNAVAILABLE',
          message: 'BE 1 lỗi tạm thời',
        });
      }

      const idemKey = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : null;
      if (idemKey && state.refundIdempotency.has(idemKey)) {
        return sendJson(res, 200, state.refundIdempotency.get(idemKey));
      }

      const job = state.jobs.get(jobId);
      if (job) {
        if (job.user_id && String(job.user_id) === String(body.requested_by)) {
          return sendJson(res, 403, { code: 'SELF_REFUND', message: 'Không được tự hoàn tiền cho chính mình' });
        }
        if (job.refunded) {
          return sendJson(res, 409, { code: 'REFUND_ALREADY_DONE', message: 'Lệnh này đã được hoàn tiền' });
        }
        const needsAdmin = job.has_error_log === false || job.reader_30d_exceeded === true;
        if (needsAdmin) {
          const isAdminApprover =
            body.approved_by &&
            (state.adminIds.size === 0 || state.adminIds.has(String(body.approved_by)));
          if (!isAdminApprover) {
            return sendJson(res, 422, {
              code: 'NEEDS_ADMIN_NO_ERROR_LOG',
              message: 'Hoàn tiền này cần quản trị viên (ADMIN) duyệt',
            });
          }
        }
        job.refunded = true;
      }

      const refundId = crypto.randomUUID();
      const responsePayload = {
        refund_id: refundId,
        job_id: jobId,
        amount: body.amount ?? job?.amount_captured ?? 0,
        free_sheets: job?.free_sheets_used ?? 0,
        payment_mode: 'PER_JOB',
        payment_ref: job?.payment_ref ?? null,
        hold_ref: null,
        user_id: job?.user_id ?? null,
        transfer_status: Number(body.amount ?? 0) > 0 ? 'BY_BE2' : 'NONE',
      };

      state.recordedRefunds.push({ ...responsePayload, body, idemKey });
      if (idemKey) {
        state.refundIdempotency.set(idemKey, responsePayload);
      }
      return sendJson(res, 200, responsePayload);
    }

    // 8. POST /internal/print-jobs/events
    if (method === 'POST' && pathname === '/internal/print-jobs/events') {
      const events = Array.isArray(body?.events) ? body.events : [];
      const results = [];
      for (const ev of events) {
        if (state.seenEventIds.has(ev.event_id)) {
          results.push({ event_id: ev.event_id, accepted: true, reason: 'DUPLICATE' });
          continue;
        }
        state.seenEventIds.add(ev.event_id);
        state.receivedEvents.push(ev);

        const job = state.jobs.get(ev.job_id);
        if (job) {
          job.events = job.events || [];
          job.events.push(ev);
          if (ev.event_type === 'DONE') {
            job.status = 'COMPLETED';
            job.sheets_printed = ev.sheets;
            job.amount_captured = job.amount_held ?? job.amount_paid ?? 0;
          } else if (['JAM', 'OUT_OF_TONER', 'ERROR'].includes(ev.event_type)) {
            job.status = 'PARTIAL';
            job.sheets_printed = ev.sheets;
            job.has_error_log = true;
          } else if (ev.event_type === 'PROGRESS' || ev.event_type === 'RELEASED') {
            job.status = 'PRINTING';
            job.sheets_printed = ev.sheets;
          }
        }
        results.push({ event_id: ev.event_id, accepted: true });
      }
      return sendJson(res, 200, { results });
    }

    return sendJson(res, 404, { code: 'NOT_FOUND', message: `Mock BE 1 không có route ${method} ${pathname}` });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    state,
    getCalls,
    resetCalls() {
      state.calls.length = 0;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/**
 * Khởi động full stack BE 2 W2 (`createAppW2`) trên cổng động (`0`) với PostgreSQL 18 thật + mock BE 1 HTTP.
 */
export async function startAcceptanceContext({
  databaseUrl = getTestDatabaseUrl(),
  jwtSecret = TEST_JWT_SECRET,
  serviceToken = TEST_SERVICE_TOKEN,
  alertRefundThreshold = 5,
  alertMfaThreshold = 5,
} = {}) {
  await ensureSchemaAndSeed(databaseUrl);
  initDb(databaseUrl);

  const mockBe1 = await createMockBe1Server({ serviceToken });
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: 8000,
    LOG_LEVEL: 'silent',
    DATABASE_URL: databaseUrl,
    JWT_SECRET: jwtSecret,
    SERVICE_TOKEN: serviceToken,
    STAFF_MFA_REQUIRED: 'true',
    STAFF_REFRESH_TOKEN_TTL: '12',
    BE1_BASE_URL: mockBe1.baseUrl,
    BE1_TIMEOUT_MS: '5000',
    PAYMENT_MODE: 'PER_JOB',
    SCHEDULER_ENABLED: 'false',
    TZ: 'Asia/Ho_Chi_Minh',
    ALERT_REFUND_STAFF_24H_COUNT: String(alertRefundThreshold),
    ALERT_MFA_FAIL_1H_COUNT: String(alertMfaThreshold),
  });

  const app = createAppW2(config);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  activeContextCount += 1;

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const gateway = createSandboxGateway();

  async function requestJson(urlPath, { method = 'GET', headers = {}, body } = {}) {
    const reqHeaders = { ...headers };
    if (body !== undefined && !reqHeaders['content-type'] && !reqHeaders['Content-Type']) {
      reqHeaders['content-type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
    }
    return { status: res.status, headers: res.headers, body: data };
  }

  return {
    baseUrl,
    config,
    db: getDb(),
    mockBe1,
    gateway,
    requestJson,
    signWebhook(provider, payload) {
      return gateway.signWebhook(provider, payload);
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await mockBe1.close();
      activeContextCount = Math.max(0, activeContextCount - 1);
      if (activeContextCount === 0) {
        await closeDb();
      }
    },
  };
}
