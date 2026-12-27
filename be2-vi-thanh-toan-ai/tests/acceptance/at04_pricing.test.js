import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  SEED_IDS,
  TEST_SERVICE_TOKEN,
  signStaffToken,
  startAcceptanceContext,
} from './helpers.js';

let ctx;

async function cleanupAt04Tables(db) {
  const res = await db.query(`SELECT id FROM price_table WHERE version LIKE 'at04-%'`);
  if (res.rowCount === 0) return;
  const ids = res.rows.map((r) => r.id);
  await db.query(
    `DELETE FROM price_snapshot WHERE rule_id IN (SELECT id FROM price_rule WHERE table_id = ANY($1::uuid[]))`,
    [ids]
  );
  await db.query(`DELETE FROM price_rule WHERE table_id = ANY($1::uuid[])`, [ids]);
  await db.query(`DELETE FROM price_table WHERE id = ANY($1::uuid[])`, [ids]);
}

before(async () => {
  ctx = await startAcceptanceContext();
  await cleanupAt04Tables(ctx.db);
});

after(async () => {
  if (ctx) {
    await cleanupAt04Tables(ctx.db);
    await ctx.close();
  }
});

test('AT-04: CRUD bảng giá trên PostgreSQL 18, EXCLUDE USING gist, khoảng liền kề, PUT /rules & POST /prices/quote', async () => {
  const adminId = crypto.randomUUID();
  const librarianId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const adminTok = signStaffToken({ id: adminId, role: 'ADMIN', mfa: true });
  const adminNoMfaTok = signStaffToken({ id: adminId, role: 'ADMIN', mfa: false });
  const librarianTok = signStaffToken({ id: librarianId, role: 'LIBRARIAN', mfa: true });

  const t1Version = `at04-v1-${Date.now()}`;
  const t2Version = `at04-v2-${Date.now()}`;

  // 1. RBAC & 2FA: LIBRARIAN đọc được GET /prices/tables, bị chặn POST (403); ADMIN thiếu 2FA -> 401 MFA_REQUIRED
  const libList = await ctx.requestJson('/prices/tables?active=true', {
    headers: { authorization: `Bearer ${librarianTok}` },
  });
  assert.equal(libList.status, 200);
  assert.ok(libList.body.items.some((t) => t.id === SEED_IDS.PRICE_TABLE_V1));

  const libCreate = await ctx.requestJson('/prices/tables', {
    method: 'POST',
    headers: { authorization: `Bearer ${librarianTok}` },
    body: { version: 'at04-forbidden', validFrom: '2022-01-01T00:00:00Z' },
  });
  assert.equal(libCreate.status, 403);

  const noMfaCreate = await ctx.requestJson('/prices/tables', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminNoMfaTok}` },
    body: { version: 'at04-nomfa', validFrom: '2022-01-01T00:00:00Z' },
  });
  assert.equal(noMfaCreate.status, 401);
  assert.equal(noMfaCreate.body.code, 'MFA_REQUIRED');

  // 2. Tạo bảng giá có validTo <= validFrom -> 422 INVALID_DATE_RANGE
  const invalidRange = await ctx.requestJson('/prices/tables', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      version: 'at04-invalid-range',
      validFrom: '2022-06-01T00:00:00Z',
      validTo: '2022-06-01T00:00:00Z',
    },
  });
  assert.equal(invalidRange.status, 422);
  assert.equal(invalidRange.body.code, 'INVALID_DATE_RANGE');

  // 3. Tạo bảng giá trùng vùng hiệu lực với v1.0-default ([2026-01-01+07:00, inf)) -> EXCLUDE USING gist trả 409 PRICE_TABLE_OVERLAP
  const overlapSeed = await ctx.requestJson('/prices/tables', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      version: 'at04-overlap-seed',
      validFrom: '2026-06-01T00:00:00Z',
      validTo: null,
    },
  });
  assert.equal(overlapSeed.status, 409);
  assert.equal(overlapSeed.body.code, 'PRICE_TABLE_OVERLAP');

  // 4. Tạo 2 bảng giá liền kề [2022-01-01, 2022-06-01) và [2022-06-01, 2023-01-01) -> đều thành công
  const createT1 = await ctx.requestJson('/prices/tables', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      version: t1Version,
      name: 'Bảng giá HK1 2022',
      description: 'Test AT-04',
      validFrom: '2022-01-01T00:00:00Z',
      validTo: '2022-06-01T00:00:00Z',
      rules: [
        { readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1, unitPrice: 400 },
        { readerGroup: 'STUDENT', paperSize: 'A4', color: true, sides: 2, unitPrice: 2500 },
      ],
    },
  });
  assert.equal(createT1.status, 201);
  const t1Id = createT1.body.id;
  assert.equal(createT1.body.rules.length, 2);

  const createT2 = await ctx.requestJson('/prices/tables', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      version: t2Version,
      name: 'Bảng giá HK2 2022',
      validFrom: '2022-06-01T00:00:00Z',
      validTo: '2023-01-01T00:00:00Z',
      rules: [{ readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1, unitPrice: 450 }],
    },
  });
  assert.equal(createT2.status, 201);
  const t2Id = createT2.body.id;

  // 5. Tạo bảng giá chồng lấn một phần [2022-05-01, 2022-07-01) -> 409 PRICE_TABLE_OVERLAP
  const overlapPartial = await ctx.requestJson('/prices/tables', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      version: 'at04-overlap-partial',
      validFrom: '2022-05-01T00:00:00Z',
      validTo: '2022-07-01T00:00:00Z',
    },
  });
  assert.equal(overlapPartial.status, 409);
  assert.equal(overlapPartial.body.code, 'PRICE_TABLE_OVERLAP');

  // 6. Trùng version -> 409 DUPLICATE_PRICE_TABLE_VERSION
  const dupVersion = await ctx.requestJson('/prices/tables', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      version: t1Version,
      validFrom: '2021-01-01T00:00:00Z',
      validTo: '2021-06-01T00:00:00Z',
    },
  });
  assert.equal(dupVersion.status, 409);
  assert.equal(dupVersion.body.code, 'DUPLICATE_PRICE_TABLE_VERSION');

  // 7. GET /prices/tables?active=false & GET /prices/tables/:id (cả 200 và 404)
  const inactiveList = await ctx.requestJson('/prices/tables?active=false&page=1&pageSize=20', {
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
  });
  assert.equal(inactiveList.status, 200);
  assert.ok(inactiveList.body.items.some((t) => t.id === t1Id));

  const emptyPage = await ctx.requestJson('/prices/tables?page=999&pageSize=20', {
    headers: { authorization: `Bearer ${adminTok}` },
  });
  assert.equal(emptyPage.status, 200);
  assert.equal(emptyPage.body.items.length, 0);

  const detailOk = await ctx.requestJson(`/prices/tables/${t1Id}`, {
    headers: { authorization: `Bearer ${librarianTok}` },
  });
  assert.equal(detailOk.status, 200);
  assert.equal(detailOk.body.rules.length, 2);

  const detailMissing = await ctx.requestJson(`/prices/tables/${crypto.randomUUID()}`, {
    headers: { authorization: `Bearer ${adminTok}` },
  });
  assert.equal(detailMissing.status, 404);
  assert.equal(detailMissing.body.code, 'PRICE_TABLE_NOT_FOUND');

  // 8. PATCH /prices/tables/:id: sửa mô tả hợp lệ, và chặn kéo dài validTo đè sang t2
  const patchOk = await ctx.requestJson(`/prices/tables/${t1Id}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { name: 'Bảng giá HK1 2022 (đã cập nhật)', description: 'Updated' },
  });
  assert.equal(patchOk.status, 200);
  assert.equal(patchOk.body.name, 'Bảng giá HK1 2022 (đã cập nhật)');

  const patchOverlap = await ctx.requestJson(`/prices/tables/${t1Id}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { validTo: '2022-08-01T00:00:00Z' },
  });
  assert.equal(patchOverlap.status, 409);
  assert.equal(patchOverlap.body.code, 'PRICE_TABLE_OVERLAP');

  // 9. POST /prices/tables/:id/close: kiểm tra closeAt <= validFrom (422) và close hợp lệ (200)
  const closeBad = await ctx.requestJson(`/prices/tables/${t2Id}/close`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { closeAt: '2022-05-01T00:00:00Z' },
  });
  assert.equal(closeBad.status, 422);
  assert.equal(closeBad.body.code, 'INVALID_DATE_RANGE');

  const closeOk = await ctx.requestJson(`/prices/tables/${t2Id}/close`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminTok}` },
    body: { closeAt: '2022-11-01T00:00:00Z' },
  });
  assert.equal(closeOk.status, 200);
  assert.equal(closeOk.body.validTo, '2022-11-01T00:00:00.000Z');

  // 10. Tạo price_snapshot trỏ vào price_rule của t1 -> PUT /rules upsert không bị lỗi ON DELETE RESTRICT
  const quoteSnap = await ctx.requestJson('/prices/quote', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: {
      userId,
      userGroup: 'STUDENT',
      paperSize: 'A4',
      color: 'BW',
      duplex: false,
      freeSheets: 2,
      paidSheets: 5,
      at: '2022-03-01T00:00:00Z',
    },
  });
  assert.equal(quoteSnap.status, 200);
  assert.equal(quoteSnap.body.unitPrice, 400);
  assert.equal(quoteSnap.body.total, 2000);
  assert.ok(quoteSnap.body.priceSnapshotId);

  const upsertRules = await ctx.requestJson(`/prices/tables/${t1Id}/rules`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${adminTok}` },
    body: {
      rules: [
        { readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1, unitPrice: 420 },
        { readerGroup: 'LECTURER', paperSize: 'A3', color: true, sides: 2, unitPrice: 7000 },
      ],
    },
  });
  assert.equal(upsertRules.status, 200);
  const updatedRule = upsertRules.body.rules.find(
    (r) => r.readerGroup === 'STUDENT' && r.paperSize === 'A4' && !r.color && r.sides === 1
  );
  assert.equal(updatedRule.unitPrice, 420);

  // Kiểm tra price_snapshot cũ vẫn nguyên vẹn trong DB
  const snapRow = await ctx.db.query(`SELECT amount, rule_id FROM price_snapshot WHERE id = $1`, [
    quoteSnap.body.priceSnapshotId,
  ]);
  assert.equal(snapRow.rowCount, 1);
  assert.equal(Number(snapRow.rows[0].amount), 2000);
  assert.equal(snapRow.rows[0].rule_id, updatedRule.id);

  // 11. POST /prices/quote trên bảng giá hiện hành v1.0-default:
  //     - paidSheets = 0 (100% tờ miễn phí)
  const quoteZeroPaid = await ctx.requestJson('/prices/quote', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: {
      userId,
      userGroup: 'STUDENT',
      paperSize: 'A4',
      color: 'BW',
      duplex: false,
      freeSheets: 10,
      paidSheets: 0,
    },
  });
  assert.equal(quoteZeroPaid.status, 200);
  assert.equal(quoteZeroPaid.body.unitPrice, 500);
  assert.equal(quoteZeroPaid.body.total, 0);

  //     - A3 + COLOR + duplex + LECTURER (2000 * 2 * 1.5 * 1.2 = 7200/tờ)
  const quoteLecturerA3ColorDuplex = await ctx.requestJson('/prices/quote', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: {
      userId,
      userGroup: 'LECTURER',
      paperSize: 'A3',
      color: 'COLOR',
      duplex: true,
      freeSheets: 0,
      paidSheets: 3,
    },
  });
  assert.equal(quoteLecturerA3ColorDuplex.status, 200);
  assert.equal(quoteLecturerA3ColorDuplex.body.unitPrice, 7200);
  assert.equal(quoteLecturerA3ColorDuplex.body.total, 21600);

  //     - Validation paidSheets âm -> 400 BAD_REQUEST & thời điểm không có bảng giá -> 404 PRICE_RULE_NOT_FOUND
  const quoteBad = await ctx.requestJson('/prices/quote', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: {
      userId,
      userGroup: 'STUDENT',
      paperSize: 'A4',
      color: 'BW',
      duplex: false,
      freeSheets: 0,
      paidSheets: -1,
    },
  });
  assert.equal(quoteBad.status, 400);

  const quoteNoRule = await ctx.requestJson('/prices/quote', {
    method: 'POST',
    headers: { 'x-service-token': TEST_SERVICE_TOKEN },
    body: {
      userId,
      userGroup: 'STUDENT',
      paperSize: 'A4',
      color: 'BW',
      duplex: false,
      freeSheets: 0,
      paidSheets: 1,
      at: '1999-01-01T00:00:00Z',
    },
  });
  assert.equal(quoteNoRule.status, 404);
  assert.equal(quoteNoRule.body.code, 'PRICE_RULE_NOT_FOUND');
});
