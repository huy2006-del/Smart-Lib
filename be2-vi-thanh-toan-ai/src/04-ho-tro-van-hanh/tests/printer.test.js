import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import { AppError } from '../../core/errors.js';
import { createAuthMiddleware } from '../../core/middleware/auth.js';
import { errorHandler, notFoundHandler } from '../../core/middleware/errorHandler.js';
import { requestIdMiddleware } from '../../core/middleware/requestId.js';
import { createPrinterRoutes } from '../api/printerStubRoutes.js';
import { printerRepo as realPrinterRepo } from '../data/printerRepo.js';
import {
  assertValidPrinterQr,
  createPrinterSchema,
  forwardEventsSchema,
  listAgentsQuerySchema,
  syncPrinterQrSchema,
} from '../domain/printerSchemas.js';
import {
  computeEffectivePrinterStatus,
  createPrinterService,
  hashAgentToken,
} from '../domain/printerService.js';

const JWT_SECRET = 'printer-unit-test-jwt-secret-32chars!';
const SERVICE_TOKEN = 'printer-unit-test-service-token-123';

const IDS = {
  CAMPUS_1: '11111111-1111-4111-8111-111111111101',
  ADMIN_1: '22222222-2222-4222-8222-222222222201',
  LIBRARIAN_1: '22222222-2222-4222-8222-222222222202',
  AGENT_SEEDED: '33333333-3333-4333-8333-333333333301',
  PRINTER_1: '44444444-4444-4444-8444-444444444401',
  PRINTER_2: '44444444-4444-4444-8444-444444444402',
  JOB_1: '55555555-5555-4555-8555-555555555501',
  JOB_2: '55555555-5555-4555-8555-555555555502',
};

function signStaffToken({ id = IDS.ADMIN_1, role = 'ADMIN', mfa = true, staffSinceOffsetSec = -60 } = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: id,
      grp: 'STAFF',
      typ: 'access',
      role,
      mfa,
      staff_since: nowSec + staffSinceOffsetSec,
    },
    JWT_SECRET
  );
}

function createFakeStore({ preSeeded = true } = {}) {
  const agents = new Map();
  const printers = new Map();
  const dispatches = [];
  const idemRecords = new Map();
  const audits = [];
  const forwardedBatches = [];

  if (preSeeded) {
    agents.set(IDS.AGENT_SEEDED, {
      id: IDS.AGENT_SEEDED,
      campusId: IDS.CAMPUS_1,
      name: 'Seeded Agent CS1',
      version: '1.0.0-mock',
      status: 'ACTIVE',
      online: true,
      lastSeen: new Date().toISOString(),
      tokenHash: null,
      metadata: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    printers.set(IDS.PRINTER_1, {
      id: IDS.PRINTER_1,
      agentId: IDS.AGENT_SEEDED,
      qrCode: 'SLP1.CS1-T1-01',
      name: 'Tầng 1 · Máy 01',
      model: null,
      location: null,
      status: 'READY',
      supportsColor: true,
      supportsA3: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  function decoratePrinter(p) {
    if (!p) return null;
    const a = agents.get(p.agentId);
    return {
      ...p,
      campusId: a?.campusId ?? null,
      agentOnline: a ? Boolean(a.online) : false,
      agentStatus: a?.status ?? 'ACTIVE',
    };
  }

  function sanitizeAgent(a) {
    if (!a) return null;
    const { tokenHash: _ignored, ...publicAgent } = a;
    return { ...publicAgent };
  }

  function ensureUniqueQr(qrCode, excludePrinterId = null) {
    for (const p of printers.values()) {
      if (p.qrCode === qrCode && p.id !== excludePrinterId) {
        throw new AppError(409, 'DUPLICATE_PRINTER_QR', 'Mã QR máy in đã tồn tại trên hệ thống');
      }
    }
  }

  const advisoryLocks = [];
  const keyMutexes = new Map();

  function createTxSession() {
    const heldKeys = [];
    const client = {
      async query(sql, params = []) {
        if (sql.includes('pg_advisory_xact_lock')) {
          const lockKey = params[0];
          advisoryLocks.push(lockKey);
          const prev = keyMutexes.get(lockKey) || Promise.resolve();
          let release;
          const next = new Promise((resolve) => {
            release = resolve;
          });
          keyMutexes.set(lockKey, prev.then(() => next));
          await prev;
          heldKeys.push({ lockKey, release });
          return { rowCount: 1, rows: [{ pg_advisory_xact_lock: '' }] };
        }
        if (sql.includes('FROM idempotency_record')) {
          const [scope, key] = params;
          const hit = idemRecords.get(`${scope}:${key}`);
          if (!hit) return { rowCount: 0, rows: [] };
          return {
            rowCount: 1,
            rows: [
              {
                request_hash: hit.requestHash,
                status_code: hit.statusCode,
                response_body: hit.body,
              },
            ],
          };
        }
        if (sql.includes('INSERT INTO idempotency_record')) {
          const [scope, key, requestHash, statusCode, bodyJson] = params;
          const k = `${scope}:${key}`;
          if (!idemRecords.has(k)) {
            idemRecords.set(k, {
              requestHash,
              statusCode,
              body: JSON.parse(bodyJson),
            });
          }
          return { rowCount: 1, rows: [] };
        }
        throw new Error(`Unexpected raw SQL in mock client: ${sql}`);
      },
    };
    return {
      client,
      releaseAll() {
        for (const { release } of heldKeys) release();
      },
    };
  }

  const runInTx = async (fn) => {
    const tx = createTxSession();
    try {
      return await fn(tx.client);
    } finally {
      tx.releaseAll();
    }
  };

  const printerRepo = {
    async findAgentById(id) {
      return sanitizeAgent(agents.get(id));
    },
    async findAgentByTokenHash(tokenHash) {
      for (const a of agents.values()) {
        if (a.tokenHash && a.tokenHash === tokenHash) {
          return sanitizeAgent(a);
        }
      }
      return null;
    },
    async upsertAgent({ id = null, campusId = null, name = null, version = '1.0.0', tokenHash, metadata = null }) {
      const now = new Date().toISOString();
      if (id && agents.has(id)) {
        const current = agents.get(id);
        const updated = {
          ...current,
          campusId: campusId ?? current.campusId,
          name: name ?? current.name,
          version: version ?? current.version,
          tokenHash,
          metadata: metadata ?? current.metadata,
          status: 'ACTIVE',
          online: true,
          lastSeen: now,
          updatedAt: now,
        };
        agents.set(id, updated);
        return { agent: sanitizeAgent(updated), created: false };
      }
      if (!campusId) {
        throw new AppError(400, 'CAMPUS_ID_REQUIRED', 'campusId là bắt buộc khi đăng ký agent mới');
      }
      const newId = id || crypto.randomUUID();
      const created = {
        id: newId,
        campusId,
        name,
        version,
        status: 'ACTIVE',
        online: true,
        lastSeen: now,
        tokenHash,
        metadata,
        createdAt: now,
        updatedAt: now,
      };
      agents.set(newId, created);
      return { agent: sanitizeAgent(created), created: true };
    },
    async updateAgentHeartbeat(id, { version = null, online = true, metadata = null }) {
      const current = agents.get(id);
      if (!current) return null;
      const updated = {
        ...current,
        version: version ?? current.version,
        online,
        metadata: metadata ?? current.metadata,
        lastSeen: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      agents.set(id, updated);
      return sanitizeAgent(updated);
    },
    async listAgents(filters = {}) {
      let items = Array.from(agents.values()).map(sanitizeAgent);
      if (filters.campusId) items = items.filter((a) => a.campusId === filters.campusId);
      if (filters.status) items = items.filter((a) => a.status === filters.status);
      if (filters.online !== undefined) items = items.filter((a) => a.online === filters.online);
      return {
        items,
        pagination: { page: filters.page || 1, pageSize: filters.pageSize || 20, total: items.length, totalPages: 1 },
      };
    },
    async listPrintersByAgent(agentId) {
      return Array.from(printers.values())
        .filter((p) => p.agentId === agentId)
        .map(decoratePrinter);
    },
    async findPrinterById(id) {
      return decoratePrinter(printers.get(id));
    },
    async findPrinterByQr(qrCode) {
      for (const p of printers.values()) {
        if (p.qrCode === qrCode) return decoratePrinter(p);
      }
      return null;
    },
    async createPrinter({
      id = null,
      agentId,
      qrCode,
      name = null,
      model = null,
      location = null,
      status = 'READY',
      supportsColor = false,
      supportsA3 = false,
    }) {
      ensureUniqueQr(qrCode);
      const newId = id || crypto.randomUUID();
      const now = new Date().toISOString();
      const created = {
        id: newId,
        agentId,
        qrCode,
        name,
        model,
        location,
        status,
        supportsColor: Boolean(supportsColor),
        supportsA3: Boolean(supportsA3),
        createdAt: now,
        updatedAt: now,
      };
      printers.set(newId, created);
      return decoratePrinter(created);
    },
    async upsertPrinterForAgent(agentId, item) {
      const targetId = item.printerId || item.id || null;
      if (targetId && printers.has(targetId)) {
        const cur = printers.get(targetId);
        if (cur.agentId !== agentId) {
          throw new AppError(409, 'PRINTER_AGENT_MISMATCH', 'Máy in thuộc agent khác');
        }
        ensureUniqueQr(item.qrCode, targetId);
        const updated = {
          ...cur,
          qrCode: item.qrCode,
          name: item.name ?? cur.name,
          model: item.model ?? cur.model,
          location: item.location ?? cur.location,
          status: item.status ?? cur.status,
          supportsColor: item.supportsColor ?? cur.supportsColor,
          supportsA3: item.supportsA3 ?? cur.supportsA3,
          updatedAt: new Date().toISOString(),
        };
        printers.set(targetId, updated);
        return decoratePrinter(updated);
      }
      for (const p of printers.values()) {
        if (p.qrCode === item.qrCode) {
          if (p.agentId !== agentId) {
            throw new AppError(409, 'DUPLICATE_PRINTER_QR', 'Mã QR đã gắn cho máy in của agent khác');
          }
          const updated = {
            ...p,
            name: item.name ?? p.name,
            model: item.model ?? p.model,
            location: item.location ?? p.location,
            status: item.status ?? p.status,
            supportsColor: item.supportsColor ?? p.supportsColor,
            supportsA3: item.supportsA3 ?? p.supportsA3,
            updatedAt: new Date().toISOString(),
          };
          printers.set(p.id, updated);
          return decoratePrinter(updated);
        }
      }
      return this.createPrinter({ id: targetId, agentId, ...item });
    },
    async listPrinters(filters = {}) {
      let items = Array.from(printers.values()).map(decoratePrinter);
      if (filters.campusId) items = items.filter((p) => p.campusId === filters.campusId);
      if (filters.agentId) items = items.filter((p) => p.agentId === filters.agentId);
      if (filters.status) items = items.filter((p) => p.status === filters.status);
      if (filters.qrCode) items = items.filter((p) => p.qrCode === filters.qrCode);
      return {
        items,
        pagination: { page: filters.page || 1, pageSize: filters.pageSize || 20, total: items.length, totalPages: 1 },
      };
    },
    async updatePrinterStatus(id, status) {
      const p = printers.get(id);
      if (!p) return null;
      const updated = { ...p, status, updatedAt: new Date().toISOString() };
      printers.set(id, updated);
      return decoratePrinter(updated);
    },
    async updatePrinterFields(id, { status, supportsColor, supportsA3 }) {
      const p = printers.get(id);
      if (!p) return null;
      const updated = {
        ...p,
        status: status ?? p.status,
        supportsColor: supportsColor ?? p.supportsColor,
        supportsA3: supportsA3 ?? p.supportsA3,
        updatedAt: new Date().toISOString(),
      };
      printers.set(id, updated);
      return decoratePrinter(updated);
    },
    async updatePrinterQr(id, qrCode) {
      const p = printers.get(id);
      if (!p) return null;
      ensureUniqueQr(qrCode, id);
      const updated = { ...p, qrCode, updatedAt: new Date().toISOString() };
      printers.set(id, updated);
      return decoratePrinter(updated);
    },
    async createJobDispatch({ printerId, jobId, jobCode, downloadUrl, sheets, options, idempotencyKey }) {
      await Promise.resolve();
      if (dispatches.some((existing) => existing.idempotencyKey === idempotencyKey)) {
        const err = new Error('duplicate key value violates unique constraint "printer_job_dispatch_idempotency_key_key"');
        err.code = '23505';
        throw err;
      }
      const d = {
        id: crypto.randomUUID(),
        printerId,
        jobId,
        jobCode,
        downloadUrl,
        sheets,
        options: options ?? {},
        idempotencyKey,
        status: 'QUEUED',
        createdAt: new Date().toISOString(),
        deliveredAt: null,
      };
      dispatches.push(d);
      return { ...d };
    },
    async claimQueuedDispatchesForAgent(agentId) {
      const agentPrinterIds = new Set(
        Array.from(printers.values())
          .filter((p) => p.agentId === agentId)
          .map((p) => p.id)
      );
      const claimed = [];
      for (const d of dispatches) {
        if (agentPrinterIds.has(d.printerId) && d.status === 'QUEUED') {
          d.status = 'DELIVERED';
          d.deliveredAt = new Date().toISOString();
          claimed.push({ ...d });
        }
      }
      return claimed;
    },
  };

  const auditService = {
    async record(input) {
      audits.push(input);
      return input;
    },
  };

  const be1Client = {
    async sendPrinterEvents(events) {
      forwardedBatches.push(events);
      return {
        results: events.map((e) => ({ event_id: e.event_id, accepted: true })),
      };
    },
  };

  return {
    agents,
    printers,
    dispatches,
    idemRecords,
    advisoryLocks,
    audits,
    forwardedBatches,
    printerRepo,
    auditService,
    be1Client,
    runInTx,
  };
}

async function startTestApp(store) {
  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  const auth = createAuthMiddleware({
    jwtSecret: JWT_SECRET,
    serviceToken: SERVICE_TOKEN,
    staffMfaRequired: true,
    staffRefreshTokenTtlHours: 12,
  });

  app.use(
    createPrinterRoutes({
      auth,
      auditService: store.auditService,
      be1Client: store.be1Client,
      printerRepo: store.printerRepo,
      runInTx: store.runInTx,
    })
  );
  app.use(notFoundHandler);
  app.use(errorHandler);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('assertValidPrinterQr bắt buộc chuẩn SLP1.<mã_máy> và trả 422 INVALID_PRINTER_QR khi sai', () => {
  assert.equal(assertValidPrinterQr('SLP1.CS1-T1-01'), 'SLP1.CS1-T1-01');
  assert.equal(assertValidPrinterQr('  SLP1.A1_02.b  '), 'SLP1.A1_02.b');

  for (const invalid of ['', 'PRINTER-01', 'SLP2.CS1-01', 'SLP1.', 'SLP1.A', 'SLP1.-BAD', 'SLP1.CS1 01']) {
    assert.throws(
      () => assertValidPrinterQr(invalid),
      (err) => err.status === 422 && err.code === 'INVALID_PRINTER_QR'
    );
  }
});

test('POST /agents/register cấp/xoay X-Agent-Token (SHA-256), hỗ trợ pre-seeded agent và sync máy in SLP1.*', async () => {
  const store = createFakeStore({ preSeeded: true });
  const srv = await startTestApp(store);
  try {
    // 1. Thủ thư không được phép đăng ký agent (chỉ ADMIN+2FA hoặc Service Token)
    const libRes = await fetch(`${srv.baseUrl}/agents/register`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${signStaffToken({ id: IDS.LIBRARIAN_1, role: 'LIBRARIAN', mfa: true })}`,
      },
      body: JSON.stringify({ campusId: IDS.CAMPUS_1, version: '2.0.0' }),
    });
    assert.equal(libRes.status, 403);

    // 2. ADMIN chưa 2FA -> 401 MFA_REQUIRED
    const noMfaRes = await fetch(`${srv.baseUrl}/agents/register`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${signStaffToken({ id: IDS.ADMIN_1, role: 'ADMIN', mfa: false })}`,
      },
      body: JSON.stringify({ campusId: IDS.CAMPUS_1, version: '2.0.0' }),
    });
    assert.equal(noMfaRes.status, 401);
    assert.equal((await noMfaRes.json()).code, 'MFA_REQUIRED');

    // 3. QR không hợp lệ -> 422 INVALID_PRINTER_QR
    const badQrRes = await fetch(`${srv.baseUrl}/agents/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({
        agentId: IDS.AGENT_SEEDED,
        campusId: IDS.CAMPUS_1,
        version: '2.0.0',
        printers: [{ qrCode: 'BAD-QR-01', name: 'Sai chuẩn' }],
      }),
    });
    assert.equal(badQrRes.status, 422);
    assert.equal((await badQrRes.json()).code, 'INVALID_PRINTER_QR');

    // 4. Đăng ký agent pre-seeded (token_hash trước đó null) -> cấp token mới, lưu SHA-256 hash, sync máy in
    const regRes = await fetch(`${srv.baseUrl}/agents/register`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${signStaffToken({ id: IDS.ADMIN_1, role: 'ADMIN', mfa: true })}`,
      },
      body: JSON.stringify({
        agentId: IDS.AGENT_SEEDED,
        campusId: IDS.CAMPUS_1,
        name: 'Agent CS1 Updated',
        version: '2.1.0',
        printers: [
          {
            id: IDS.PRINTER_1,
            qrCode: 'SLP1.CS1-T1-01',
            name: 'Tầng 1 · Máy 01',
            status: 'READY',
            supportsColor: true,
            supportsA3: true,
          },
          {
            id: IDS.PRINTER_2,
            qrCode: 'SLP1.CS1-T2-02',
            name: 'Tầng 2 · Máy 02',
            status: 'READY',
            supportsColor: false,
            supportsA3: false,
          },
        ],
      }),
    });
    assert.equal(regRes.status, 201);
    const body = await regRes.json();
    assert.ok(body.agentToken);
    assert.equal(body.agent.id, IDS.AGENT_SEEDED);
    assert.equal(body.agent.tokenHash, undefined); // Không lộ tokenHash ra response
    assert.equal(body.printers.length, 2);
    assert.equal(store.agents.get(IDS.AGENT_SEEDED).tokenHash, hashAgentToken(body.agentToken));
    assert.equal(store.audits.at(-1).action, 'AGENT_REGISTERED');

    // 5. Xoay (rotate) token bằng lần register tiếp theo: token cũ không còn hợp lệ
    const oldToken = body.agentToken;
    const rotRes = await fetch(`${srv.baseUrl}/agents/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({ agentId: IDS.AGENT_SEEDED, version: '2.1.1' }),
    });
    assert.equal(rotRes.status, 201);
    const rotBody = await rotRes.json();
    assert.notEqual(rotBody.agentToken, oldToken);

    const oldHb = await fetch(`${srv.baseUrl}/agents/${IDS.AGENT_SEEDED}/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': oldToken },
      body: JSON.stringify({}),
    });
    assert.equal(oldHb.status, 401);
    assert.equal((await oldHb.json()).code, 'AGENT_TOKEN_INVALID');

    const newHb = await fetch(`${srv.baseUrl}/agents/${IDS.AGENT_SEEDED}/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': rotBody.agentToken },
      body: JSON.stringify({}),
    });
    assert.equal(newHb.status, 200);
  } finally {
    await srv.close();
  }
});

test('GET /printers/by-qr/:qr phản ánh agent.online=false thành OFFLINE & khớp hợp đồng BE 1 MayIn', async () => {
  const store = createFakeStore({ preSeeded: true });
  const srv = await startTestApp(store);
  try {
    // Thiếu X-Service-Token -> 401
    const unauth = await fetch(`${srv.baseUrl}/printers/by-qr/SLP1.CS1-T1-01`);
    assert.equal(unauth.status, 401);

    // Agent online + printer READY -> READY
    const okRes = await fetch(`${srv.baseUrl}/printers/by-qr/SLP1.CS1-T1-01`, {
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), {
      printerId: IDS.PRINTER_1,
      campusId: IDS.CAMPUS_1,
      name: 'Tầng 1 · Máy 01',
      status: 'READY',
      supportsColor: true,
      supportsA3: true,
    });

    // Agent offline dù printer READY -> trả hiệu lực OFFLINE
    store.agents.get(IDS.AGENT_SEEDED).online = false;
    const offlineRes = await fetch(`${srv.baseUrl}/printers/by-qr/SLP1.CS1-T1-01`, {
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    assert.equal(offlineRes.status, 200);
    assert.equal((await offlineRes.json()).status, 'OFFLINE');

    // Không tìm thấy -> 404 PRINTER_NOT_FOUND
    const notFound = await fetch(`${srv.baseUrl}/printers/by-qr/SLP1.UNKNOWN-99`, {
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    assert.equal(notFound.status, 404);
    assert.equal((await notFound.json()).code, 'PRINTER_NOT_FOUND');

    // QR sai chuẩn -> 422 INVALID_PRINTER_QR
    const badQr = await fetch(`${srv.baseUrl}/printers/by-qr/NOT_SLP1`, {
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    assert.equal(badQr.status, 422);
    assert.equal((await badQr.json()).code, 'INVALID_PRINTER_QR');
  } finally {
    await srv.close();
  }
});

test('POST /printers/:printerId/jobs kiểm tra Idempotency-Key, agent online (503), printer READY (409) & heartbeat nhận pendingJobs', async () => {
  const store = createFakeStore({ preSeeded: true });
  const srv = await startTestApp(store);
  try {
    // Đăng ký agent lấy token
    const reg = await (
      await fetch(`${srv.baseUrl}/agents/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
        body: JSON.stringify({ agentId: IDS.AGENT_SEEDED, version: '2.0.0' }),
      })
    ).json();

    const dispatchPayload = {
      jobId: IDS.JOB_1,
      jobCode: 'IN-0001',
      downloadUrl: 'https://minio.local/jobs/1.pdf',
      sheets: 10,
      options: { copies: 1, paper_size: 'A4', color: 'BW', duplex: false, page_range: null },
    };

    // 1. Thiếu Idempotency-Key -> 400
    const noIdem = await fetch(`${srv.baseUrl}/printers/${IDS.PRINTER_1}/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify(dispatchPayload),
    });
    assert.equal(noIdem.status, 400);
    assert.equal((await noIdem.json()).code, 'IDEMPOTENCY_KEY_REQUIRED');

    // 2. Agent offline -> 503 AGENT_OFFLINE
    store.agents.get(IDS.AGENT_SEEDED).online = false;
    const offRes = await fetch(`${srv.baseUrl}/printers/${IDS.PRINTER_1}/jobs`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'dispatch-off-1',
      },
      body: JSON.stringify(dispatchPayload),
    });
    assert.equal(offRes.status, 503);
    assert.equal((await offRes.json()).code, 'AGENT_OFFLINE');

    // 3. Agent online nhưng printer MAINTENANCE -> 409 PRINTER_UNAVAILABLE
    store.agents.get(IDS.AGENT_SEEDED).online = true;
    store.printers.get(IDS.PRINTER_1).status = 'MAINTENANCE';
    const maintRes = await fetch(`${srv.baseUrl}/printers/${IDS.PRINTER_1}/jobs`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'dispatch-maint-1',
      },
      body: JSON.stringify(dispatchPayload),
    });
    assert.equal(maintRes.status, 409);
    assert.equal((await maintRes.json()).code, 'PRINTER_UNAVAILABLE');

    // 4. Sẵn sàng -> 201 { dispatchRef }, lưu QUEUED
    store.printers.get(IDS.PRINTER_1).status = 'READY';
    const okRes = await fetch(`${srv.baseUrl}/printers/${IDS.PRINTER_1}/jobs`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'dispatch-ok-1',
      },
      body: JSON.stringify(dispatchPayload),
    });
    assert.equal(okRes.status, 201);
    const okBody = await okRes.json();
    assert.ok(okBody.dispatchRef);
    assert.equal(okBody.status, 'QUEUED');

    // 5. Replay cùng Idempotency-Key + cùng payload -> 200 Idempotent-Replayed: true
    const replayRes = await fetch(`${srv.baseUrl}/printers/${IDS.PRINTER_1}/jobs`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'dispatch-ok-1',
      },
      body: JSON.stringify(dispatchPayload),
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.headers.get('idempotent-replayed'), 'true');
    assert.equal((await replayRes.json()).dispatchRef, okBody.dispatchRef);

    // 6. Cùng Idempotency-Key nhưng khác payload -> 409 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD
    const conflictRes = await fetch(`${srv.baseUrl}/printers/${IDS.PRINTER_1}/jobs`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': SERVICE_TOKEN,
        'idempotency-key': 'dispatch-ok-1',
      },
      body: JSON.stringify({ ...dispatchPayload, sheets: 99 }),
    });
    assert.equal(conflictRes.status, 409);
    assert.equal((await conflictRes.json()).code, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD');

    // 7. Heartbeat lấy pendingJobs & cập nhật status ERROR -> ghi audit PRINTER_STATUS_CHANGED
    const hbRes = await fetch(`${srv.baseUrl}/agents/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': reg.agentToken },
      body: JSON.stringify({
        version: '2.0.1',
        printers: [{ printerId: IDS.PRINTER_1, status: 'ERROR', detail: 'Paper jam tray 1' }],
      }),
    });
    assert.equal(hbRes.status, 200);
    const hbBody = await hbRes.json();
    assert.equal(hbBody.ok, true);
    assert.equal(hbBody.pendingJobs.length, 1);
    assert.equal(hbBody.pendingJobs[0].dispatchRef, okBody.dispatchRef);
    assert.equal(store.dispatches[0].status, 'DELIVERED');
    assert.ok(store.audits.some((a) => a.action === 'PRINTER_STATUS_CHANGED' && a.after.status === 'ERROR'));

    // Heartbeat lần 2 không trả trùng job đã DELIVERED
    const hb2 = await (
      await fetch(`${srv.baseUrl}/agents/${IDS.AGENT_SEEDED}/heartbeat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-agent-token': reg.agentToken },
        body: JSON.stringify({}),
      })
    ).json();
    assert.equal(hb2.pendingJobs.length, 0);
  } finally {
    await srv.close();
  }
});

test('POST /agents/:id/events & POST /printers/events chuẩn hóa sang BE 1 snake_case SuKien', async () => {
  const store = createFakeStore({ preSeeded: true });
  const srv = await startTestApp(store);
  try {
    const reg = await (
      await fetch(`${srv.baseUrl}/agents/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
        body: JSON.stringify({ agentId: IDS.AGENT_SEEDED, version: '2.0.0' }),
      })
    ).json();

    const evRes = await fetch(`${srv.baseUrl}/agents/${IDS.AGENT_SEEDED}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': reg.agentToken },
      body: JSON.stringify({
        events: [
          {
            eventId: 'ev-camel-1',
            jobId: IDS.JOB_1,
            printerId: IDS.PRINTER_1,
            eventType: 'PROGRESS',
            sheets: 4,
            detail: 'Printing page 4',
            occurredAt: '2026-12-27T03:00:00+07:00',
          },
          {
            event_id: 'ev-snake-2',
            job_id: IDS.JOB_2,
            printer_id: IDS.PRINTER_1,
            event_type: 'DONE',
            sheets: 10,
            occurred_at: '2026-12-27T03:01:00Z',
          },
        ],
      }),
    });
    assert.equal(evRes.status, 200);
    const evBody = await evRes.json();
    assert.equal(evBody.forwarded, 2);
    assert.equal(store.forwardedBatches.length, 1);
    assert.deepEqual(store.forwardedBatches[0], [
      {
        event_id: 'ev-camel-1',
        job_id: IDS.JOB_1,
        printer_id: IDS.PRINTER_1,
        event_type: 'PROGRESS',
        sheets: 4,
        detail: 'Printing page 4',
        occurred_at: '2026-12-26T20:00:00.000Z',
      },
      {
        event_id: 'ev-snake-2',
        job_id: IDS.JOB_2,
        printer_id: IDS.PRINTER_1,
        event_type: 'DONE',
        sheets: 10,
        detail: null,
        occurred_at: '2026-12-27T03:01:00.000Z',
      },
    ]);

    // POST /printers/events qua X-Service-Token
    const pEvRes = await fetch(`${srv.baseUrl}/printers/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({
        events: [
          {
            event_id: 'ev-jam-3',
            job_id: IDS.JOB_1,
            event_type: 'JAM',
            sheets: 5,
            occurred_at: '2026-12-27T03:02:00Z',
          },
        ],
      }),
    });
    assert.equal(pEvRes.status, 200);
    assert.equal(store.forwardedBatches.length, 2);
    assert.equal(store.forwardedBatches[1][0].event_type, 'JAM');
    assert.equal(store.forwardedBatches[1][0].printer_id, null);

    // Token của agent khác gửi vào /agents/:id/events -> 403 AGENT_TOKEN_MISMATCH
    const otherId = '33333333-3333-4333-8333-333333333399';
    const mismatchRes = await fetch(`${srv.baseUrl}/agents/${otherId}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': reg.agentToken },
      body: JSON.stringify({ events: [] }),
    });
    assert.equal(mismatchRes.status, 403);
    assert.equal((await mismatchRes.json()).code, 'AGENT_TOKEN_MISMATCH');
  } finally {
    await srv.close();
  }
});

test('CRUD & đồng bộ QR máy in (POST /printers, PATCH status/qr, POST /printers/sync-qr, GET /agents, GET /printers)', async () => {
  const store = createFakeStore({ preSeeded: true });
  const srv = await startTestApp(store);
  const adminTok = signStaffToken({ id: IDS.ADMIN_1, role: 'ADMIN', mfa: true });
  const libTok = signStaffToken({ id: IDS.LIBRARIAN_1, role: 'LIBRARIAN', mfa: true });

  try {
    // Tạo máy in mới (ADMIN)
    const createRes = await fetch(`${srv.baseUrl}/printers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({
        agentId: IDS.AGENT_SEEDED,
        qrCode: 'SLP1.CS1-T2-02',
        name: 'Tầng 2 · Máy 02',
        model: 'HP LaserJet M404',
        location: 'Phòng đọc tầng 2',
        status: 'READY',
        supportsColor: false,
        supportsA3: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdPrinter = await createRes.json();
    assert.equal(createdPrinter.qrCode, 'SLP1.CS1-T2-02');

    // Trùng QR -> 409 DUPLICATE_PRINTER_QR
    const dupRes = await fetch(`${srv.baseUrl}/printers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({
        agentId: IDS.AGENT_SEEDED,
        qrCode: 'SLP1.CS1-T2-02',
        name: 'Duplicate',
      }),
    });
    assert.equal(dupRes.status, 409);
    assert.equal((await dupRes.json()).code, 'DUPLICATE_PRINTER_QR');

    // Thủ thư cập nhật trạng thái máy in -> 200
    const statusRes = await fetch(`${srv.baseUrl}/printers/${createdPrinter.id}/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${libTok}` },
      body: JSON.stringify({ status: 'MAINTENANCE', reason: 'Thay mực' }),
    });
    assert.equal(statusRes.status, 200);
    assert.equal((await statusRes.json()).status, 'MAINTENANCE');

    // Cập nhật QR hợp lệ & chặn QR trùng/sai chuẩn
    const badPatchQr = await fetch(`${srv.baseUrl}/printers/${createdPrinter.id}/qr`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ qrCode: 'INVALID' }),
    });
    assert.equal(badPatchQr.status, 422);

    const dupPatchQr = await fetch(`${srv.baseUrl}/printers/${createdPrinter.id}/qr`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ qrCode: 'SLP1.CS1-T1-01' }),
    });
    assert.equal(dupPatchQr.status, 409);

    const okPatchQr = await fetch(`${srv.baseUrl}/printers/${createdPrinter.id}/qr`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ qrCode: 'SLP1.CS1-T2-02B' }),
    });
    assert.equal(okPatchQr.status, 200);
    assert.equal((await okPatchQr.json()).qrCode, 'SLP1.CS1-T2-02B');

    // Đồng bộ hàng loạt POST /printers/sync-qr
    const syncRes = await fetch(`${srv.baseUrl}/printers/sync-qr`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({
        agentId: IDS.AGENT_SEEDED,
        items: [
          { printerId: createdPrinter.id, qrCode: 'SLP1.CS1-T2-03', name: 'Tầng 2 · Máy 03' },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = await syncRes.json();
    assert.equal(syncBody.count, 1);
    assert.equal(syncBody.synced[0].qrCode, 'SLP1.CS1-T2-03');

    // GET /agents & GET /agents/:id & GET /printers
    const agentsRes = await (
      await fetch(`${srv.baseUrl}/agents`, { headers: { authorization: `Bearer ${libTok}` } })
    ).json();
    assert.equal(agentsRes.items.length, 1);

    const agentDetail = await (
      await fetch(`${srv.baseUrl}/agents/${IDS.AGENT_SEEDED}`, { headers: { authorization: `Bearer ${libTok}` } })
    ).json();
    assert.equal(agentDetail.printers.length, 2);

    const printersList = await (
      await fetch(`${srv.baseUrl}/printers?status=MAINTENANCE`, { headers: { authorization: `Bearer ${libTok}` } })
    ).json();
    assert.equal(printersList.items.length, 1);
    assert.equal(printersList.items[0].qrCode, 'SLP1.CS1-T2-03');
  } finally {
    await srv.close();
  }
});

test('PrinterService direct unit edge cases: DISABLED agent & missing be1Client', async () => {
  const store = createFakeStore({ preSeeded: true });
  const svc = createPrinterService({
    printerRepo: store.printerRepo,
    auditService: store.auditService,
    be1Client: null,
    runInTx: store.runInTx,
  });

  const reg = await svc.registerAgent({ agentId: IDS.AGENT_SEEDED, version: '1.0.0' });
  store.agents.get(IDS.AGENT_SEEDED).status = 'DISABLED';

  await assert.rejects(
    () => svc.authenticateAgentToken(reg.agentToken),
    (err) => err.status === 403 && err.code === 'AGENT_DISABLED'
  );

  await assert.rejects(
    () =>
      svc.forwardEvents({
        events: [
          {
            event_id: 'e1',
            job_id: IDS.JOB_1,
            printer_id: null,
            event_type: 'DONE',
            sheets: 1,
            detail: null,
            occurred_at: '2026-12-27T00:00:00Z',
          },
        ],
      }),
    (err) => err.status === 503 && err.code === 'BE1_UNAVAILABLE'
  );
});

test('POST /printers/:printerId/jobs đồng thời (Promise.all) cùng Idempotency-Key được khóa advisory và replay 200', async () => {
  const store = createFakeStore({ preSeeded: true });
  const srv = await startTestApp(store);
  try {
    const payload = {
      jobId: IDS.JOB_1,
      jobCode: 'IN-CONC-1',
      downloadUrl: 'https://minio.local/jobs/conc-1.pdf',
      sheets: 5,
      options: { copies: 1, paper_size: 'A4', color: 'BW', duplex: false, page_range: null },
    };
    const key = 'dispatch-concurrent-1';

    const [res1, res2] = await Promise.all([
      fetch(`${srv.baseUrl}/printers/${IDS.PRINTER_1}/jobs`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-service-token': SERVICE_TOKEN,
          'idempotency-key': key,
        },
        body: JSON.stringify(payload),
      }),
      fetch(`${srv.baseUrl}/printers/${IDS.PRINTER_1}/jobs`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-service-token': SERVICE_TOKEN,
          'idempotency-key': key,
        },
        body: JSON.stringify(payload),
      }),
    ]);

    const body1 = await res1.json();
    const body2 = await res2.json();
    const statuses = [res1.status, res2.status].sort((a, b) => a - b);

    assert.deepEqual(statuses, [200, 201]);
    assert.equal(body1.dispatchRef, body2.dispatchRef);
    assert.equal(store.dispatches.length, 1);
    assert.deepEqual(store.advisoryLocks, [`printer:dispatch:${key}`, `printer:dispatch:${key}`]);

    const replayedRes = res1.status === 200 ? res1 : res2;
    assert.equal(replayedRes.headers.get('idempotent-replayed'), 'true');
  } finally {
    await srv.close();
  }
});

test('printerRepo trực tiếp với mock PostgreSQL client phủ đầy đủ các phương thức & lỗi 23505', async () => {
  const agentRows = new Map();
  const printerRows = new Map();
  const dispatchRows = [];

  function makeDuplicateError() {
    const err = new Error('duplicate key value violates unique constraint');
    err.code = '23505';
    return err;
  }

  function decoratePrinterSqlRow(p) {
    if (!p) return null;
    const a = agentRows.get(p.agent_id);
    return {
      ...p,
      campus_id: a?.campus_id ?? null,
      agent_online: a ? a.online : false,
      agent_status: a?.status ?? 'ACTIVE',
    };
  }

  const mockClient = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('SELECT * FROM site_agent WHERE id = $1')) {
        const row = agentRows.get(params[0]);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (normalized.startsWith('SELECT id FROM site_agent WHERE id = $1 FOR UPDATE')) {
        const row = agentRows.get(params[0]);
        return { rowCount: row ? 1 : 0, rows: row ? [{ id: row.id }] : [] };
      }
      if (normalized.startsWith('SELECT * FROM site_agent WHERE token_hash = $1')) {
        const found = Array.from(agentRows.values()).find((a) => a.token_hash === params[0]);
        return { rowCount: found ? 1 : 0, rows: found ? [found] : [] };
      }
      if (normalized.startsWith('UPDATE site_agent SET campus_id =')) {
        const [id, campusId, name, version, tokenHash, metadataJson] = params;
        const cur = agentRows.get(id);
        if (!cur) return { rowCount: 0, rows: [] };
        const updated = {
          ...cur,
          campus_id: campusId ?? cur.campus_id,
          name: name ?? cur.name,
          version: version ?? cur.version,
          token_hash: tokenHash,
          metadata: metadataJson ? JSON.parse(metadataJson) : cur.metadata,
          status: 'ACTIVE',
          online: true,
          last_seen: '2026-12-27T03:00:00Z',
          updated_at: '2026-12-27T03:00:00Z',
        };
        agentRows.set(id, updated);
        return { rowCount: 1, rows: [updated] };
      }
      if (normalized.startsWith('INSERT INTO site_agent (id, campus_id')) {
        const [id, campusId, name, version, tokenHash, metadataJson] = params;
        const created = {
          id,
          campus_id: campusId,
          name,
          version,
          status: 'ACTIVE',
          token_hash: tokenHash,
          metadata: metadataJson ? JSON.parse(metadataJson) : null,
          online: true,
          last_seen: '2026-12-27T03:00:00Z',
          created_at: '2026-12-27T03:00:00Z',
          updated_at: '2026-12-27T03:00:00Z',
        };
        agentRows.set(id, created);
        return { rowCount: 1, rows: [created] };
      }
      if (normalized.startsWith('INSERT INTO site_agent (campus_id')) {
        const [campusId, name, version, tokenHash, metadataJson] = params;
        const id = crypto.randomUUID();
        const created = {
          id,
          campus_id: campusId,
          name,
          version,
          status: 'ACTIVE',
          token_hash: tokenHash,
          metadata: metadataJson ? JSON.parse(metadataJson) : null,
          online: true,
          last_seen: '2026-12-27T03:00:00Z',
          created_at: '2026-12-27T03:00:00Z',
          updated_at: '2026-12-27T03:00:00Z',
        };
        agentRows.set(id, created);
        return { rowCount: 1, rows: [created] };
      }
      if (normalized.startsWith('UPDATE site_agent SET version =')) {
        const [id, version, online, metadataJson] = params;
        const cur = agentRows.get(id);
        if (!cur) return { rowCount: 0, rows: [] };
        const updated = {
          ...cur,
          version: version ?? cur.version,
          online,
          metadata: metadataJson ? JSON.parse(metadataJson) : cur.metadata,
          last_seen: '2026-12-27T03:05:00Z',
          updated_at: '2026-12-27T03:05:00Z',
        };
        agentRows.set(id, updated);
        return { rowCount: 1, rows: [updated] };
      }
      if (normalized.startsWith('SELECT COUNT(*)::int AS total FROM site_agent')) {
        return { rowCount: 1, rows: [{ total: agentRows.size }] };
      }
      if (normalized.startsWith('SELECT * FROM site_agent')) {
        return { rowCount: agentRows.size, rows: Array.from(agentRows.values()) };
      }

      if (normalized.startsWith('SELECT p.*, a.campus_id, a.online AS agent_online, a.status AS agent_status FROM printer p JOIN site_agent a ON a.id = p.agent_id WHERE p.agent_id = $1')) {
        const list = Array.from(printerRows.values())
          .filter((p) => p.agent_id === params[0])
          .map(decoratePrinterSqlRow);
        return { rowCount: list.length, rows: list };
      }
      if (normalized.startsWith('SELECT p.*, a.campus_id, a.online AS agent_online, a.status AS agent_status FROM printer p JOIN site_agent a ON a.id = p.agent_id WHERE p.id = $1')) {
        const row = decoratePrinterSqlRow(printerRows.get(params[0]));
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (normalized.startsWith('SELECT p.*, a.campus_id, a.online AS agent_online, a.status AS agent_status FROM printer p JOIN site_agent a ON a.id = p.agent_id WHERE p.qr_code = $1')) {
        const found = Array.from(printerRows.values()).find((p) => p.qr_code === params[0]);
        const row = decoratePrinterSqlRow(found);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (normalized.startsWith('SELECT * FROM printer WHERE id = $1 FOR UPDATE')) {
        const row = printerRows.get(params[0]);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (normalized.startsWith('SELECT * FROM printer WHERE qr_code = $1 FOR UPDATE')) {
        const found = Array.from(printerRows.values()).find((p) => p.qr_code === params[0]);
        return { rowCount: found ? 1 : 0, rows: found ? [found] : [] };
      }
      if (normalized.startsWith('INSERT INTO printer (id, agent_id')) {
        const [id, agentId, qrCode, name, model, location, status, supportsColor, supportsA3] = params;
        if (Array.from(printerRows.values()).some((p) => p.qr_code === qrCode)) {
          throw makeDuplicateError();
        }
        const row = {
          id,
          agent_id: agentId,
          qr_code: qrCode,
          name,
          model,
          location,
          status,
          supports_color: supportsColor,
          supports_a3: supportsA3,
          created_at: '2026-12-27T03:00:00Z',
          updated_at: '2026-12-27T03:00:00Z',
        };
        printerRows.set(id, row);
        return { rowCount: 1, rows: [row] };
      }
      if (normalized.startsWith('INSERT INTO printer (agent_id')) {
        const [agentId, qrCode, name, model, location, status, supportsColor, supportsA3] = params;
        if (qrCode === 'SLP1.DB-ERR-99') {
          const otherErr = new Error('connection lost');
          otherErr.code = '08006';
          throw otherErr;
        }
        if (Array.from(printerRows.values()).some((p) => p.qr_code === qrCode)) {
          throw makeDuplicateError();
        }
        const id = crypto.randomUUID();
        const row = {
          id,
          agent_id: agentId,
          qr_code: qrCode,
          name,
          model,
          location,
          status,
          supports_color: supportsColor,
          supports_a3: supportsA3,
          created_at: '2026-12-27T03:00:00Z',
          updated_at: '2026-12-27T03:00:00Z',
        };
        printerRows.set(id, row);
        return { rowCount: 1, rows: [row] };
      }
      if (normalized.startsWith('UPDATE printer SET qr_code = $2, name =')) {
        const [id, qrCode, name, model, location, status, supportsColor, supportsA3] = params;
        const cur = printerRows.get(id);
        if (!cur) return { rowCount: 0, rows: [] };
        if (Array.from(printerRows.values()).some((p) => p.qr_code === qrCode && p.id !== id)) {
          throw makeDuplicateError();
        }
        const updated = {
          ...cur,
          qr_code: qrCode,
          name: name ?? cur.name,
          model: model ?? cur.model,
          location: location ?? cur.location,
          status: status ?? cur.status,
          supports_color: supportsColor ?? cur.supports_color,
          supports_a3: supportsA3 ?? cur.supports_a3,
          updated_at: '2026-12-27T03:05:00Z',
        };
        printerRows.set(id, updated);
        return { rowCount: 1, rows: [updated] };
      }
      if (normalized.startsWith('UPDATE printer SET name =')) {
        const [id, name, model, location, status, supportsColor, supportsA3] = params;
        const cur = printerRows.get(id);
        if (!cur) return { rowCount: 0, rows: [] };
        const updated = {
          ...cur,
          name: name ?? cur.name,
          model: model ?? cur.model,
          location: location ?? cur.location,
          status: status ?? cur.status,
          supports_color: supportsColor ?? cur.supports_color,
          supports_a3: supportsA3 ?? cur.supports_a3,
          updated_at: '2026-12-27T03:05:00Z',
        };
        printerRows.set(id, updated);
        return { rowCount: 1, rows: [updated] };
      }
      if (normalized.startsWith('SELECT COUNT(*)::int AS total FROM printer p')) {
        return { rowCount: 1, rows: [{ total: printerRows.size }] };
      }
      if (normalized.startsWith('SELECT p.*, a.campus_id, a.online AS agent_online, a.status AS agent_status FROM printer p')) {
        const list = Array.from(printerRows.values()).map(decoratePrinterSqlRow);
        return { rowCount: list.length, rows: list };
      }
      if (normalized.startsWith('UPDATE printer SET status = $2')) {
        const [id, status] = params;
        const cur = printerRows.get(id);
        if (!cur) return { rowCount: 0, rows: [] };
        printerRows.set(id, { ...cur, status });
        return { rowCount: 1, rows: [{ id }] };
      }
      if (normalized.startsWith('UPDATE printer SET status = COALESCE')) {
        const [id, status, supportsColor, supportsA3] = params;
        const cur = printerRows.get(id);
        if (!cur) return { rowCount: 0, rows: [] };
        printerRows.set(id, {
          ...cur,
          status: status ?? cur.status,
          supports_color: supportsColor ?? cur.supports_color,
          supports_a3: supportsA3 ?? cur.supports_a3,
        });
        return { rowCount: 1, rows: [{ id }] };
      }
      if (normalized.startsWith('UPDATE printer SET qr_code = $2, updated_at')) {
        const [id, qrCode] = params;
        const cur = printerRows.get(id);
        if (!cur) return { rowCount: 0, rows: [] };
        if (Array.from(printerRows.values()).some((p) => p.qr_code === qrCode && p.id !== id)) {
          throw makeDuplicateError();
        }
        printerRows.set(id, { ...cur, qr_code: qrCode });
        return { rowCount: 1, rows: [{ id }] };
      }
      if (normalized.startsWith('INSERT INTO printer_job_dispatch')) {
        const [printerId, jobId, jobCode, downloadUrl, sheets, optionsJson, idempotencyKey] = params;
        const row = {
          id: crypto.randomUUID(),
          printer_id: printerId,
          job_id: jobId,
          job_code: jobCode,
          download_url: downloadUrl,
          sheets,
          options: JSON.parse(optionsJson),
          idempotency_key: idempotencyKey,
          status: 'QUEUED',
          created_at: '2026-12-27T03:00:00Z',
          delivered_at: null,
        };
        dispatchRows.push(row);
        return { rowCount: 1, rows: [row] };
      }
      if (normalized.startsWith('WITH claimed AS')) {
        const [agentId] = params;
        const claimed = [];
        for (const d of dispatchRows) {
          const p = printerRows.get(d.printer_id);
          if (p && p.agent_id === agentId && d.status === 'QUEUED') {
            d.status = 'DELIVERED';
            d.delivered_at = '2026-12-27T03:06:00Z';
            claimed.push(d);
          }
        }
        return { rowCount: claimed.length, rows: claimed };
      }

      throw new Error(`Unhandled SQL in mockClient: ${normalized}`);
    },
  };

  // 1. upsertAgent: thiếu campusId khi tạo mới -> 400 CAMPUS_ID_REQUIRED
  await assert.rejects(
    () => realPrinterRepo.upsertAgent({ tokenHash: 'h0' }, mockClient),
    (err) => err.status === 400 && err.code === 'CAMPUS_ID_REQUIRED'
  );

  // 2. upsertAgent: tạo mới không có id & có metadata, tạo mới có id, cập nhật lại id
  const createdAuto = await realPrinterRepo.upsertAgent(
    { campusId: IDS.CAMPUS_1, name: 'Auto Agent', version: '1.0.0', tokenHash: 'hash-auto', metadata: { os: 'linux' } },
    mockClient
  );
  assert.equal(createdAuto.created, true);
  assert.deepEqual(createdAuto.agent.metadata, { os: 'linux' });

  const agent2Id = '33333333-3333-4333-8333-333333333302';
  const createdWithId = await realPrinterRepo.upsertAgent(
    { id: agent2Id, campusId: IDS.CAMPUS_1, tokenHash: 'hash-a2' },
    mockClient
  );
  assert.equal(createdWithId.created, true);
  const updatedWithId = await realPrinterRepo.upsertAgent(
    { id: agent2Id, version: '1.2.0', tokenHash: 'hash-a2-rot', metadata: { rack: 2 } },
    mockClient
  );
  assert.equal(updatedWithId.created, false);
  assert.equal(updatedWithId.agent.version, '1.2.0');

  // 3. findAgentById, findAgentByTokenHash, updateAgentHeartbeat, listAgents (có & không có filter)
  assert.equal((await realPrinterRepo.findAgentByTokenHash('hash-a2-rot', mockClient)).id, agent2Id);
  assert.equal(await realPrinterRepo.findAgentById('00000000-0000-0000-0000-000000000000', mockClient), null);
  assert.equal(
    (await realPrinterRepo.updateAgentHeartbeat(agent2Id, { online: false, metadata: { temp: 40 } }, mockClient)).online,
    false
  );
  assert.equal(
    await realPrinterRepo.updateAgentHeartbeat('00000000-0000-0000-0000-000000000000', {}, mockClient),
    null
  );

  const listAllAgents = await realPrinterRepo.listAgents({}, mockClient);
  assert.equal(listAllAgents.pagination.total, 2);
  const listFilteredAgents = await realPrinterRepo.listAgents(
    { campusId: IDS.CAMPUS_1, status: 'ACTIVE', online: true, page: 1, pageSize: 10 },
    mockClient
  );
  assert.equal(listFilteredAgents.pagination.total, 2);

  // 4. createPrinter (có id & không có id), 23505 -> 409, non-23505 rethrow
  const p1 = await realPrinterRepo.createPrinter(
    { id: IDS.PRINTER_1, agentId: createdAuto.agent.id, qrCode: 'SLP1.REPO-01', name: 'Repo 01' },
    mockClient
  );
  assert.equal(p1.id, IDS.PRINTER_1);
  const p2 = await realPrinterRepo.createPrinter(
    { agentId: agent2Id, qrCode: 'SLP1.REPO-02', supportsColor: true },
    mockClient
  );
  assert.ok(p2.id);

  await assert.rejects(
    () => realPrinterRepo.createPrinter({ agentId: agent2Id, qrCode: 'SLP1.REPO-02' }, mockClient),
    (err) => err.status === 409 && err.code === 'DUPLICATE_PRINTER_QR'
  );
  await assert.rejects(
    () => realPrinterRepo.createPrinter({ agentId: agent2Id, qrCode: 'SLP1.DB-ERR-99' }, mockClient),
    (err) => err.code === '08006'
  );

  // 5. upsertPrinterForAgent: đủ 6 nhánh (targetId khớp/khác agent/chưa có; byQr khớp/khác agent/tạo mới)
  const up1 = await realPrinterRepo.upsertPrinterForAgent(
    createdAuto.agent.id,
    { printerId: IDS.PRINTER_1, qrCode: 'SLP1.REPO-01', location: 'L1' },
    mockClient
  );
  assert.equal(up1.location, 'L1');

  await assert.rejects(
    () =>
      realPrinterRepo.upsertPrinterForAgent(
        agent2Id,
        { printerId: IDS.PRINTER_1, qrCode: 'SLP1.REPO-01' },
        mockClient
      ),
    (err) => err.status === 409 && err.code === 'PRINTER_AGENT_MISMATCH'
  );

  const upNewWithId = await realPrinterRepo.upsertPrinterForAgent(
    createdAuto.agent.id,
    { id: IDS.PRINTER_2, qrCode: 'SLP1.REPO-03' },
    mockClient
  );
  assert.equal(upNewWithId.id, IDS.PRINTER_2);

  const upByQrSame = await realPrinterRepo.upsertPrinterForAgent(
    agent2Id,
    { qrCode: 'SLP1.REPO-02', model: 'Canon-X' },
    mockClient
  );
  assert.equal(upByQrSame.model, 'Canon-X');

  await assert.rejects(
    () => realPrinterRepo.upsertPrinterForAgent(createdAuto.agent.id, { qrCode: 'SLP1.REPO-02' }, mockClient),
    (err) => err.status === 409 && err.code === 'DUPLICATE_PRINTER_QR'
  );

  const upCreatedByQr = await realPrinterRepo.upsertPrinterForAgent(
    agent2Id,
    { qrCode: 'SLP1.REPO-04', name: 'New 04' },
    mockClient
  );
  assert.equal(upCreatedByQr.qrCode, 'SLP1.REPO-04');

  // 6. listPrintersByAgent, findPrinterByQr, listPrinters (có & không có filter)
  assert.equal((await realPrinterRepo.listPrintersByAgent(agent2Id, mockClient)).length, 2);
  assert.equal((await realPrinterRepo.findPrinterByQr('SLP1.REPO-04', mockClient)).id, upCreatedByQr.id);
  assert.equal((await realPrinterRepo.listPrinters({}, mockClient)).pagination.total, 4);
  assert.equal(
    (
      await realPrinterRepo.listPrinters(
        { campusId: IDS.CAMPUS_1, agentId: agent2Id, status: 'READY', qrCode: 'SLP1.REPO-04', page: 1, pageSize: 5 },
        mockClient
      )
    ).pagination.total,
    4
  );

  // 7. updatePrinterStatus, updatePrinterFields, updatePrinterQr (tìm thấy, null, 23505)
  assert.equal(await realPrinterRepo.updatePrinterStatus('00000000-0000-0000-0000-000000000000', 'ERROR', mockClient), null);
  assert.equal((await realPrinterRepo.updatePrinterStatus(p1.id, 'ERROR', mockClient)).status, 'ERROR');
  assert.equal(await realPrinterRepo.updatePrinterFields('00000000-0000-0000-0000-000000000000', {}, mockClient), null);
  assert.equal((await realPrinterRepo.updatePrinterFields(p1.id, { supportsA3: true }, mockClient)).supportsA3, true);
  assert.equal(await realPrinterRepo.updatePrinterQr('00000000-0000-0000-0000-000000000000', 'SLP1.NONE-00', mockClient), null);
  await assert.rejects(
    () => realPrinterRepo.updatePrinterQr(p1.id, 'SLP1.REPO-02', mockClient),
    (err) => err.status === 409 && err.code === 'DUPLICATE_PRINTER_QR'
  );
  assert.equal((await realPrinterRepo.updatePrinterQr(p1.id, 'SLP1.REPO-01B', mockClient)).qrCode, 'SLP1.REPO-01B');

  // 8. createJobDispatch & claimQueuedDispatchesForAgent
  const disp = await realPrinterRepo.createJobDispatch(
    {
      printerId: p1.id,
      jobId: IDS.JOB_1,
      jobCode: 'IN-REPO-1',
      downloadUrl: 'https://minio.local/1.pdf',
      sheets: 3,
      idempotencyKey: 'repo-disp-1',
    },
    mockClient
  );
  assert.equal(disp.status, 'QUEUED');
  const claimed = await realPrinterRepo.claimQueuedDispatchesForAgent(createdAuto.agent.id, mockClient);
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].status, 'DELIVERED');
});

test('printerService & routes: phủ các nhánh lỗi 404/403/409, sync-qr đa nhánh và X-Agent-Token rỗng', async () => {
  const store = createFakeStore({ preSeeded: true });
  const srv = await startTestApp(store);
  const svc = createPrinterService({
    printerRepo: store.printerRepo,
    auditService: store.auditService,
    be1Client: store.be1Client,
    runInTx: store.runInTx,
  });

  try {
    assert.equal(computeEffectivePrinterStatus(null), null);
    assert.equal(await svc.authenticateAgentToken('   '), null);

    // Tạo agent thứ 2 để kiểm tra các nhánh mismatch giữa agent
    const reg1 = await svc.registerAgent({ agentId: IDS.AGENT_SEEDED, version: '1.0.0' });
    const reg2 = await svc.registerAgent({ campusId: IDS.CAMPUS_1, name: 'Agent 2', version: '1.0.0' });
    const printerA2 = await svc.createPrinter({
      agentId: reg2.agent.id,
      qrCode: 'SLP1.CS1-T3-01',
      name: 'Tầng 3',
    });

    // getAgentById 404, createPrinter 404 agent
    const unknownId = '99999999-9999-4999-8999-999999999999';
    await assert.rejects(
      () => svc.getAgentById(unknownId),
      (err) => err.status === 404 && err.code === 'AGENT_NOT_FOUND'
    );
    await assert.rejects(
      () => svc.createPrinter({ agentId: unknownId, qrCode: 'SLP1.CS1-T9-01' }),
      (err) => err.status === 404 && err.code === 'AGENT_NOT_FOUND'
    );

    // heartbeat edge cases: mismatch token, 404 agent, disabled agent, lookup by qrCode, printer not found, mismatch printer
    await assert.rejects(
      () => svc.heartbeat(reg2.agent.id, {}, { agent: reg1.agent }),
      (err) => err.status === 403 && err.code === 'AGENT_TOKEN_MISMATCH'
    );
    await assert.rejects(
      () => svc.heartbeat(unknownId, {}),
      (err) => err.status === 404 && err.code === 'AGENT_NOT_FOUND'
    );
    await assert.rejects(
      () => svc.heartbeat(reg1.agent.id, { printers: [{ qrCode: 'SLP1.UNKNOWN-01', status: 'READY' }] }),
      (err) => err.status === 404 && err.code === 'PRINTER_NOT_FOUND'
    );
    await assert.rejects(
      () => svc.heartbeat(reg1.agent.id, { printers: [{ printerId: printerA2.id, status: 'ERROR' }] }),
      (err) => err.status === 403 && err.code === 'PRINTER_AGENT_MISMATCH'
    );

    // heartbeat cập nhật bằng qrCode sang READY (không ghi audit PRINTER_STATUS_CHANGED)
    const hbQr = await svc.heartbeat(reg1.agent.id, {
      printers: [{ qrCode: 'SLP1.CS1-T1-01', status: 'READY' }],
    });
    assert.equal(hbQr.ok, true);

    // updatePrinterStatus: 404, 403 agent mismatch, giữ nguyên status không sinh audit mới
    await assert.rejects(
      () => svc.updatePrinterStatus(unknownId, { status: 'OFFLINE' }),
      (err) => err.status === 404 && err.code === 'PRINTER_NOT_FOUND'
    );
    await assert.rejects(
      () => svc.updatePrinterStatus(printerA2.id, { status: 'OFFLINE' }, { agent: reg1.agent }),
      (err) => err.status === 403 && err.code === 'PRINTER_AGENT_MISMATCH'
    );
    const auditBefore = store.audits.length;
    await svc.updatePrinterStatus(IDS.PRINTER_1, { status: 'READY' });
    assert.equal(store.audits.length, auditBefore);

    // updatePrinterQr: 404 và giữ nguyên QR không sinh audit mới
    await assert.rejects(
      () => svc.updatePrinterQr(unknownId, { qrCode: 'SLP1.CS1-T9-99' }),
      (err) => err.status === 404 && err.code === 'PRINTER_NOT_FOUND'
    );
    await svc.updatePrinterQr(IDS.PRINTER_1, { qrCode: 'SLP1.CS1-T1-01' });
    assert.equal(store.audits.length, auditBefore);

    // syncPrinterQrs: mismatch targetId agent, existingByQr same agent, existingByQr different agent, thiếu agentId, agentId không tồn tại, tạo mới
    await assert.rejects(
      () =>
        svc.syncPrinterQrs({
          agentId: reg1.agent.id,
          items: [{ printerId: printerA2.id, qrCode: 'SLP1.CS1-T3-01' }],
        }),
      (err) => err.status === 409 && err.code === 'PRINTER_AGENT_MISMATCH'
    );
    await assert.rejects(
      () =>
        svc.syncPrinterQrs({
          agentId: reg1.agent.id,
          items: [{ qrCode: 'SLP1.CS1-T3-01' }],
        }),
      (err) => err.status === 409 && err.code === 'DUPLICATE_PRINTER_QR'
    );
    await assert.rejects(
      () => svc.syncPrinterQrs({ items: [{ qrCode: 'SLP1.CS1-NEW-01' }] }),
      (err) => err.status === 404 && err.code === 'PRINTER_NOT_FOUND'
    );
    await assert.rejects(
      () => svc.syncPrinterQrs({ agentId: unknownId, items: [{ qrCode: 'SLP1.CS1-NEW-01' }] }),
      (err) => err.status === 404 && err.code === 'AGENT_NOT_FOUND'
    );

    const syncedRes = await svc.syncPrinterQrs({
      agentId: reg2.agent.id,
      items: [
        { qrCode: 'SLP1.CS1-T3-01', name: 'Tầng 3 cập nhật' },
        { qrCode: 'SLP1.CS1-T3-02', name: 'Tầng 3 mới' },
      ],
    });
    assert.equal(syncedRes.count, 2);

    // dispatchPrintJob 404 printer
    await assert.rejects(
      () =>
        svc.dispatchPrintJob(
          unknownId,
          { jobId: IDS.JOB_1, jobCode: 'IN-404', downloadUrl: 'https://x/1.pdf', sheets: 1, options: {} },
          { idempotencyKey: 'disp-404' }
        ),
      (err) => err.status === 404 && err.code === 'PRINTER_NOT_FOUND'
    );

    // forwardEvents: empty events, 404 agent, disabled agent
    assert.deepEqual(await svc.forwardEvents({ events: [] }), { forwarded: 0, results: [] });
    await assert.rejects(
      () => svc.forwardEvents({ agentId: unknownId, events: [] }),
      (err) => err.status === 404 && err.code === 'AGENT_NOT_FOUND'
    );

    store.agents.get(reg2.agent.id).status = 'DISABLED';
    await assert.rejects(
      () => svc.heartbeat(reg2.agent.id, {}),
      (err) => err.status === 403 && err.code === 'AGENT_DISABLED'
    );
    await assert.rejects(
      () => svc.forwardEvents({ agentId: reg2.agent.id, events: [] }),
      (err) => err.status === 403 && err.code === 'AGENT_DISABLED'
    );

    // HTTP route edge cases: X-Agent-Token rỗng -> 401; /agents/heartbeat thiếu agentId -> 400; /printers/events với X-Agent-Token
    const emptyAgentTokHb = await fetch(`${srv.baseUrl}/agents/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': '   ' },
      body: JSON.stringify({}),
    });
    assert.equal(emptyAgentTokHb.status, 401);
    assert.equal((await emptyAgentTokHb.json()).code, 'AGENT_TOKEN_INVALID');

    const missingAgentIdHb = await fetch(`${srv.baseUrl}/agents/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({}),
    });
    assert.equal(missingAgentIdHb.status, 400);
    assert.equal((await missingAgentIdHb.json()).code, 'AGENT_ID_REQUIRED');

    const emptyAgentTokEv = await fetch(`${srv.baseUrl}/printers/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': '' },
      body: JSON.stringify({ events: [] }),
    });
    assert.equal(emptyAgentTokEv.status, 401);

    const agentTokEv = await fetch(`${srv.baseUrl}/printers/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': reg1.agentToken },
      body: JSON.stringify({ events: [] }),
    });
    assert.equal(agentTokEv.status, 200);
    assert.deepEqual(await agentTokEv.json(), { forwarded: 0, results: [] });

    // Route lines 77-78: lỗi 500 hoặc lỗi khác trong requireAgentOrService -> next(err)
    const malformedEv = await fetch(`${srv.baseUrl}/printers/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': reg1.agentToken },
      body: JSON.stringify({ events: [null] }),
    });
    assert.equal(malformedEv.status, 400);

    // forwardEvents với be1Client trả null -> vẫn trả { forwarded: 1 }
    const nullBe1Svc = createPrinterService({
      printerRepo: store.printerRepo,
      auditService: store.auditService,
      be1Client: { sendPrinterEvents: async () => null },
      runInTx: store.runInTx,
    });
    const nullFwd = await nullBe1Svc.forwardEvents({
      events: [
        {
          event_id: 'ev-null-be1',
          job_id: IDS.JOB_1,
          printer_id: null,
          event_type: 'DONE',
          sheets: 2,
          detail: null,
          occurred_at: '2026-12-27T00:00:00.000Z',
        },
      ],
    });
    assert.deepEqual(nullFwd, { forwarded: 1 });
  } finally {
    await srv.close();
  }
});

test('printerSchemas & printerRepo: phủ các nhánh null/empty/filter/total=0 còn lại', async () => {
  // Schemas edge cases
  assert.equal(createPrinterSchema.safeParse(null).success, false);
  assert.equal(createPrinterSchema.safeParse([]).success, false);
  assert.equal(listAgentsQuerySchema.parse({ online: 'false' }).online, false);
  assert.equal(syncPrinterQrSchema.safeParse({}).success, false);
  assert.equal(
    syncPrinterQrSchema.parse({ printers: [{ qrCode: 'SLP1.CS1-T1-01' }] }).items.length,
    1
  );
  assert.equal(forwardEventsSchema.safeParse({ events: [null] }).success, false);
  assert.equal(
    forwardEventsSchema.safeParse({
      events: [
        {
          event_id: 'e-bad-date',
          job_id: IDS.JOB_1,
          event_type: 'DONE',
          sheets: 1,
          occurred_at: 'not-a-date',
        },
      ],
    }).success,
    false
  );

  // Repo empty/minimal row branches (total === 0, null rows, optional fields missing)
  const emptyClient = {
    async query(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT COUNT(*)::int AS total')) {
        return { rowCount: 1, rows: [{ total: 0 }] };
      }
      if (normalized.startsWith('SELECT * FROM site_agent WHERE token_hash')) {
        return { rowCount: 0, rows: [] };
      }
      if (normalized.startsWith('SELECT * FROM site_agent')) {
        return { rowCount: 0, rows: [] };
      }
      if (normalized.startsWith('SELECT p.*')) {
        return { rowCount: 0, rows: [] };
      }
      if (normalized.startsWith('INSERT INTO printer_job_dispatch')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: IDS.JOB_2,
              printer_id: IDS.PRINTER_1,
              job_id: IDS.JOB_1,
              job_code: 'IN-MIN',
              download_url: 'https://x/m.pdf',
              sheets: '0',
              options: null,
              idempotency_key: 'k-min',
              status: 'QUEUED',
              created_at: null,
              delivered_at: null,
            },
          ],
        };
      }
      return { rowCount: 0, rows: [] };
    },
  };

  assert.equal(await realPrinterRepo.findAgentByTokenHash('missing', emptyClient), null);
  assert.equal(await realPrinterRepo.findPrinterByQr('SLP1.MISSING-01', emptyClient), null);
  assert.equal((await realPrinterRepo.listAgents({}, emptyClient)).pagination.totalPages, 1);
  assert.equal((await realPrinterRepo.listPrinters({}, emptyClient)).pagination.totalPages, 1);
  const minDisp = await realPrinterRepo.createJobDispatch(
    {
      printerId: IDS.PRINTER_1,
      jobId: IDS.JOB_1,
      jobCode: 'IN-MIN',
      downloadUrl: 'https://x/m.pdf',
      sheets: 0,
      idempotencyKey: 'k-min',
    },
    emptyClient
  );
  assert.deepEqual(minDisp.options, {});
  assert.equal(minDisp.deliveredAt, null);
});
