import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  SEED_IDS,
  TEST_SERVICE_TOKEN,
  signExpiredStaffToken,
  signRefreshToken,
  signStaffToken,
  signStudentToken,
  startAcceptanceContext,
} from './helpers.js';

let ctx;
const testAgentIds = [];

before(async () => {
  ctx = await startAcceptanceContext();
});

after(async () => {
  if (ctx) {
    if (testAgentIds.length > 0) {
      await ctx.db.query(`UPDATE site_agent SET online = true WHERE id = ANY($1::uuid[])`, [
        testAgentIds,
      ]);
    }
    await ctx.close();
  }
});

test('AT-09: 2FA MFA_REQUIRED, refresh token reject, 12h staff TTL & RBAC across roles', async () => {
  const staffId = crypto.randomUUID();
  const studentTok = signStudentToken();
  const noMfaAdmin = signStaffToken({ id: staffId, role: 'ADMIN', mfa: false });
  const refreshTok = signRefreshToken({ id: staffId, role: 'ADMIN', mfa: true });
  const expiredStaff = signExpiredStaffToken({ id: staffId, role: 'ADMIN', mfa: true, ttlHoursOver: 13 });

  const librarianTok = signStaffToken({ role: 'LIBRARIAN', mfa: true });
  const accountantTok = signStaffToken({ role: 'ACCOUNTANT', mfa: true });
  const supportTok = signStaffToken({ role: 'SUPPORT_L2', mfa: true });
  const adminTok = signStaffToken({ id: staffId, role: 'ADMIN', mfa: true });

  // 1. Thiếu 2FA -> 401 MFA_REQUIRED
  for (const path of ['/agents', '/printers', '/alerts', '/refunds']) {
    const res = await ctx.requestJson(path, {
      headers: { authorization: `Bearer ${noMfaAdmin}` },
    });
    assert.equal(res.status, 401, `${path} phải trả 401 khi thiếu 2FA`);
    assert.equal(res.body.code, 'MFA_REQUIRED');
  }

  // 2. Refresh token -> 401 TOKEN_INVALID
  const refRes = await ctx.requestJson('/printers', {
    headers: { authorization: `Bearer ${refreshTok}` },
  });
  assert.equal(refRes.status, 401);
  assert.equal(refRes.body.code, 'TOKEN_INVALID');

  // 3. Quá hạn phiên nhân sự 12 giờ (BR-16) -> 401 TOKEN_INVALID
  const expRes = await ctx.requestJson('/printers', {
    headers: { authorization: `Bearer ${expiredStaff}` },
  });
  assert.equal(expRes.status, 401);
  assert.equal(expRes.body.code, 'TOKEN_INVALID');

  // 4. RBAC across roles
  assert.equal(
    (await ctx.requestJson('/printers', { headers: { authorization: `Bearer ${studentTok}` } })).status,
    403
  );
  assert.equal(
    (await ctx.requestJson('/printers', { headers: { authorization: `Bearer ${accountantTok}` } })).status,
    200
  );
  assert.equal(
    (await ctx.requestJson('/agents', { headers: { authorization: `Bearer ${accountantTok}` } })).status,
    403
  );
  assert.equal(
    (await ctx.requestJson('/agents', { headers: { authorization: `Bearer ${librarianTok}` } })).status,
    200
  );
  assert.equal(
    (await ctx.requestJson('/agents', { headers: { authorization: `Bearer ${supportTok}` } })).status,
    200
  );
  assert.equal(
    (
      await ctx.requestJson('/agents/register', {
        method: 'POST',
        headers: { authorization: `Bearer ${supportTok}` },
        body: { campusId: SEED_IDS.CAMPUS_CS1, version: '2.0.0' },
      })
    ).status,
    403
  );
  assert.equal(
    (await ctx.requestJson('/alerts', { headers: { authorization: `Bearer ${supportTok}` } })).status,
    403
  );
  assert.equal(
    (await ctx.requestJson('/alerts', { headers: { authorization: `Bearer ${adminTok}` } })).status,
    200
  );
});

test('AT-09: site_agent register/rotate token, heartbeat, READY/OFFLINE/ERROR/MAINTENANCE, SLP1.* QR, job dispatch & events', async () => {
  const adminTok = signStaffToken({ role: 'ADMIN', mfa: true });
  const supportTok = signStaffToken({ role: 'SUPPORT_L2', mfa: true });
  const campusId = crypto.randomUUID();
  const suffix = Date.now().toString().slice(-6);
  const qr1 = `SLP1.AT09-${suffix}-A`;
  const qr2 = `SLP1.AT09-${suffix}-B`;
  const qr3 = `SLP1.AT09-${suffix}-C`;

  // 1. Đăng ký agent mới + sync máy in QR SLP1.*
  const reg1 = await ctx.requestJson('/agents/register', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      campusId,
      name: `Agent AT09 ${suffix}`,
      version: '2.0.0',
      metadata: { host: 'pi-cs2-01' },
      printers: [
        {
          qrCode: qr1,
          name: 'Máy AT09 A',
          model: 'Canon LBP',
          location: 'Tầng 1',
          status: 'READY',
          supportsColor: true,
          supportsA3: false,
        },
      ],
    },
  });
  assert.equal(reg1.status, 201);
  assert.equal(reg1.body.created, true);
  assert.ok(reg1.body.agentToken);
  assert.equal(reg1.body.printers.length, 1);
  const agentId = reg1.body.agent.id;
  const printer1Id = reg1.body.printers[0].id;
  const token1 = reg1.body.agentToken;
  testAgentIds.push(agentId);

  // 2. Xoay token (rotate) qua lần register tiếp theo -> token1 cũ bị 401
  const reg2 = await ctx.requestJson('/agents/register', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { agentId, version: '2.0.1' },
  });
  assert.equal(reg2.status, 201);
  assert.equal(reg2.body.created, false);
  const token2 = reg2.body.agentToken;
  assert.notEqual(token2, token1);

  const oldTokenHb = await ctx.requestJson(`/agents/${agentId}/heartbeat`, {
    method: 'POST',
    headers: { 'x-agent-token': token1 },
    body: {},
  });
  assert.equal(oldTokenHb.status, 401);
  assert.equal(oldTokenHb.body.code, 'AGENT_TOKEN_INVALID');

  // 3. Tạo máy in thứ 2 + kiểm tra 422 INVALID_PRINTER_QR & 409 DUPLICATE_PRINTER_QR
  const badQrCreate = await ctx.requestJson('/printers', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { agentId, qrCode: 'INVALID-QR-FORMAT', name: 'Bad QR' },
  });
  assert.equal(badQrCreate.status, 422);
  assert.equal(badQrCreate.body.code, 'INVALID_PRINTER_QR');

  const dupQrCreate = await ctx.requestJson('/printers', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { agentId, qrCode: qr1, name: 'Duplicate QR' },
  });
  assert.equal(dupQrCreate.status, 409);
  assert.equal(dupQrCreate.body.code, 'DUPLICATE_PRINTER_QR');

  const createP2 = await ctx.requestJson('/printers', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      agentId,
      qrCode: qr2,
      name: 'Máy AT09 B',
      status: 'READY',
      supportsColor: false,
      supportsA3: true,
    },
  });
  assert.equal(createP2.status, 201);
  const printer2Id = createP2.body.id;

  // Cập nhật QR qua PATCH /printers/:id/qr & POST /printers/sync-qr
  const dupPatchQr = await ctx.requestJson(`/printers/${printer2Id}/qr`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { qrCode: qr1 },
  });
  assert.equal(dupPatchQr.status, 409);
  assert.equal(dupPatchQr.body.code, 'DUPLICATE_PRINTER_QR');

  const okSyncQr = await ctx.requestJson('/printers/sync-qr', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      agentId,
      items: [{ printerId: printer2Id, qrCode: qr3, name: 'Máy AT09 B (Synced)' }],
    },
  });
  assert.equal(okSyncQr.status, 200);
  assert.equal(okSyncQr.body.synced[0].qrCode, qr3);

  // 4. GET /printers/by-qr/:qr khi agent online -> READY; khi agent offline -> OFFLINE; không tìm thấy -> 404
  const byQrReady = await ctx.requestJson(`/printers/by-qr/${qr1}`, {
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
  });
  assert.equal(byQrReady.status, 200);
  assert.equal(byQrReady.body.printerId, printer1Id);
  assert.equal(byQrReady.body.status, 'READY');
  assert.equal(byQrReady.body.supportsColor, true);

  const byQrMissing = await ctx.requestJson(`/printers/by-qr/SLP1.NOT-EXISTS-${suffix}`, {
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
  });
  assert.equal(byQrMissing.status, 404);
  assert.equal(byQrMissing.body.code, 'PRINTER_NOT_FOUND');

  // Agent báo offline qua heartbeat -> GET /printers/by-qr/:qr trả hiệu lực OFFLINE & dispatch trả 503 AGENT_OFFLINE
  const hbOff = await ctx.requestJson('/agents/heartbeat', {
    method: 'POST',
    headers: { 'x-agent-token': token2 },
    body: { online: false },
  });
  assert.equal(hbOff.status, 200);

  const byQrOffline = await ctx.requestJson(`/printers/by-qr/${qr1}`, {
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
  });
  assert.equal(byQrOffline.status, 200);
  assert.equal(byQrOffline.body.status, 'OFFLINE');

  const jobId = crypto.randomUUID();
  const dispatchOffline = await ctx.requestJson(`/printers/${printer1Id}/jobs`, {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at09-off-${jobId}`,
    },
    body: {
      jobId,
      jobCode: 'P-AT09-1',
      downloadUrl: 'https://minio.local/p1.pdf',
      sheets: 6,
      options: { duplex: true },
    },
  });
  assert.equal(dispatchOffline.status, 503);
  assert.equal(dispatchOffline.body.code, 'AGENT_OFFLINE');

  // Đưa agent online lại, nhưng chuyển printer sang MAINTENANCE & ERROR -> 409 PRINTER_UNAVAILABLE
  await ctx.requestJson(`/agents/${agentId}/heartbeat`, {
    method: 'POST',
    headers: { 'x-agent-token': token2 },
    body: { online: true },
  });

  for (const st of ['MAINTENANCE', 'ERROR', 'OFFLINE']) {
    const patchSt = await ctx.requestJson(`/printers/${printer1Id}/status`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${supportTok}` },
      body: { status: st, reason: `Test ${st}` },
    });
    assert.equal(patchSt.status, 200);
    assert.equal(patchSt.body.status, st);

    const dispUnavail = await ctx.requestJson(`/printers/${printer1Id}/jobs`, {
      method: 'POST',
      headers: {
        'x-service-token': TEST_SERVICE_TOKEN,
        'idempotency-key': `at09-unavail-${st}-${jobId}`,
      },
      body: {
        jobId,
        jobCode: 'P-AT09-1',
        downloadUrl: 'https://minio.local/p1.pdf',
        sheets: 6,
      },
    });
    assert.equal(dispUnavail.status, 409);
    assert.equal(dispUnavail.body.code, 'PRINTER_UNAVAILABLE');
  }

  // Đưa printer về READY -> dispatch thành công QUEUED -> heartbeat lấy pendingJobs (DELIVERED)
  const backReady = await ctx.requestJson(`/printers/${printer1Id}/status`, {
    method: 'PATCH',
    headers: { 'x-agent-token': token2 },
    body: { status: 'READY' },
  });
  assert.equal(backReady.status, 200);

  const dispOk = await ctx.requestJson(`/printers/${printer1Id}/jobs`, {
    method: 'POST',
    headers: {
      'x-service-token': TEST_SERVICE_TOKEN,
      'idempotency-key': `at09-ok-${jobId}`,
    },
    body: {
      jobId,
      jobCode: 'P-AT09-1',
      downloadUrl: 'https://minio.local/p1.pdf',
      sheets: 6,
      options: { paper_size: 'A4', color: 'COLOR', duplex: false },
    },
  });
  assert.equal(dispOk.status, 201);
  assert.equal(dispOk.body.status, 'QUEUED');

  const hbClaim = await ctx.requestJson(`/agents/${agentId}/heartbeat`, {
    method: 'POST',
    headers: { 'x-agent-token': token2 },
    body: {
      version: '2.0.2',
      printers: [{ qrCode: qr3, status: 'READY' }],
    },
  });
  assert.equal(hbClaim.status, 200);
  assert.equal(hbClaim.body.pendingJobs.length, 1);
  assert.equal(hbClaim.body.pendingJobs[0].dispatchRef, dispOk.body.dispatchRef);
  assert.equal(hbClaim.body.pendingJobs[0].jobId, jobId);

  const dispatchDb = await ctx.db.query(`SELECT status, delivered_at FROM printer_job_dispatch WHERE id = $1`, [
    dispOk.body.dispatchRef,
  ]);
  assert.equal(dispatchDb.rows[0].status, 'DELIVERED');
  assert.ok(dispatchDb.rows[0].delivered_at);

  // Heartbeat lần 2 không trả trùng job đã DELIVERED
  const hbEmpty = await ctx.requestJson('/agents/heartbeat', {
    method: 'POST',
    headers: { 'x-agent-token': token2 },
    body: {},
  });
  assert.equal(hbEmpty.status, 200);
  assert.equal(hbEmpty.body.pendingJobs.length, 0);

  // 5. GET /agents, GET /agents/:id, GET /printers filters
  const listAgents = await ctx.requestJson(`/agents?campusId=${campusId}&status=ACTIVE&online=true`, {
    headers: { authorization: `Bearer ${supportTok}` },
  });
  assert.equal(listAgents.status, 200);
  assert.equal(listAgents.body.items.length, 1);

  const agentDetail = await ctx.requestJson(`/agents/${agentId}`, {
    headers: { authorization: `Bearer ${supportTok}` },
  });
  assert.equal(agentDetail.status, 200);
  assert.equal(agentDetail.body.printers.length, 2);

  const listPrinters = await ctx.requestJson(`/printers?campusId=${campusId}&agentId=${agentId}&qrCode=${qr3}`, {
    headers: { authorization: `Bearer ${supportTok}` },
  });
  assert.equal(listPrinters.status, 200);
  assert.equal(listPrinters.body.items.length, 1);
  assert.equal(listPrinters.body.items[0].id, printer2Id);

  // 6. POST /agents/:id/events chuẩn hóa sang snake_case SuKien gửi sang BE 1
  ctx.mockBe1.resetCalls();
  const evRes = await ctx.requestJson(`/agents/${agentId}/events`, {
    method: 'POST',
    headers: { 'x-agent-token': token2 },
    body: {
      events: [
        {
          eventId: `at09-ev-1-${jobId}`,
          jobId,
          printerId: printer1Id,
          eventType: 'RELEASED',
          sheets: 0,
          detail: 'Job started',
          occurredAt: '2026-12-27T04:00:00+07:00',
        },
        {
          event_id: `at09-ev-2-${jobId}`,
          job_id: jobId,
          printer_id: printer1Id,
          event_type: 'DONE',
          sheets: 6,
          occurred_at: '2026-12-27T04:01:00Z',
        },
      ],
    },
  });
  assert.equal(evRes.status, 200);
  assert.equal(evRes.body.forwarded, 2);

  const be1EvCalls = ctx.mockBe1.getCalls('POST', '/internal/print-jobs/events');
  assert.equal(be1EvCalls.length, 1);
  assert.equal(be1EvCalls[0].body.events[0].event_id, `at09-ev-1-${jobId}`);
  assert.equal(be1EvCalls[0].body.events[0].event_type, 'RELEASED');
  assert.equal(be1EvCalls[0].body.events[1].event_id, `at09-ev-2-${jobId}`);
  assert.equal(be1EvCalls[0].body.events[1].event_type, 'DONE');

  // Agent token mismatch -> 403 AGENT_TOKEN_MISMATCH
  const mismatchEv = await ctx.requestJson(`/agents/${SEED_IDS.AGENT_CS1}/events`, {
    method: 'POST',
    headers: { 'x-agent-token': token2 },
    body: { events: [] },
  });
  assert.equal(mismatchEv.status, 403);
  assert.equal(mismatchEv.body.code, 'AGENT_TOKEN_MISMATCH');
});
