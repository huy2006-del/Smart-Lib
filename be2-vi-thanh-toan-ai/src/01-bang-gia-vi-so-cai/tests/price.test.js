import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createAuthMiddleware } from '../../core/middleware/auth.js';
import { errorHandler } from '../../core/middleware/errorHandler.js';
import { requestIdMiddleware } from '../../core/middleware/requestId.js';
import { createPriceRoutes } from '../api/priceStubRoutes.js';
import { priceRepo } from '../data/priceRepo.js';
import {
  createPriceTableSchema,
  listPriceTablesQuerySchema,
  priceRuleItemSchema,
  quotePriceSchema,
  updatePriceTableSchema,
} from '../domain/priceSchemas.js';
import { createPriceService } from '../domain/priceService.js';

const TABLE_ID_1 = '22222222-2222-4222-8222-222222222201';
const TABLE_ID_2 = '22222222-2222-4222-8222-222222222202';
const USER_ID = '11111111-1111-4111-8111-111111111101';
const ADMIN_ID = '11111111-1111-4111-8111-111111111102';
const LIBRARIAN_ID = '11111111-1111-4111-8111-111111111103';
const JWT_SECRET = 'price-unit-test-jwt-secret-32-chars!';
const SERVICE_TOKEN = 'price-unit-test-service-token';

function createInMemoryPriceEnv() {
  const tables = new Map();
  const rules = new Map();
  const snapshots = [];
  const audits = [];

  function hasOverlap(validFrom, validTo, excludeId = null) {
    const startA = new Date(validFrom).getTime();
    const endA = validTo ? new Date(validTo).getTime() : Number.POSITIVE_INFINITY;
    for (const t of tables.values()) {
      if (excludeId && t.id === excludeId) continue;
      const startB = new Date(t.validFrom).getTime();
      const endB = t.validTo ? new Date(t.validTo).getTime() : Number.POSITIVE_INFINITY;
      // [startA, endA) && [startB, endB) -> adjacent ranges (endA === startB) do NOT overlap
      if (startA < endB && startB < endA) {
        return true;
      }
    }
    return false;
  }

  let seq = 1;
  const mockRepo = {
    async listTables({ page = 1, pageSize = 20 }) {
      const all = [...tables.values()].map((t) => ({ ...t, rules: rules.get(t.id) || [] }));
      return {
        items: all,
        pagination: { page, pageSize, total: all.length, totalPages: 1 },
      };
    },
    async findTableById(id) {
      const t = tables.get(id);
      if (!t) return null;
      return { ...t, rules: rules.get(id) || [] };
    },
    async findTableByIdForUpdate(id) {
      const t = tables.get(id);
      return t ? { ...t } : null;
    },
    async insertTable(data) {
      if (hasOverlap(data.validFrom, data.validTo)) {
        const err = new Error('conflicting key value violates exclusion constraint');
        err.code = '23P01';
        throw err;
      }
      const id = seq === 1 ? TABLE_ID_1 : TABLE_ID_2;
      seq += 1;
      const rec = {
        id,
        version: data.version,
        name: data.name ?? null,
        description: data.description ?? null,
        validFrom: new Date(data.validFrom).toISOString(),
        validTo: data.validTo ? new Date(data.validTo).toISOString() : null,
        createdBy: data.createdBy ?? null,
      };
      tables.set(id, rec);
      rules.set(id, []);
      return { ...rec, rules: [] };
    },
    async updateTable(id, patch) {
      const cur = tables.get(id);
      if (!cur) return null;
      const nextFrom = patch.validFrom ?? cur.validFrom;
      const nextTo = patch.validTo !== undefined ? patch.validTo : cur.validTo;
      if (hasOverlap(nextFrom, nextTo, id)) {
        const err = new Error('conflicting key value violates exclusion constraint');
        err.code = '23P01';
        throw err;
      }
      const updated = {
        ...cur,
        ...patch,
        validFrom: new Date(nextFrom).toISOString(),
        validTo: nextTo ? new Date(nextTo).toISOString() : null,
      };
      tables.set(id, updated);
      return updated;
    },
    async closeTable(id, closeAt) {
      const cur = tables.get(id);
      if (!cur) return null;
      if (hasOverlap(cur.validFrom, closeAt, id)) {
        const err = new Error('conflicting key value violates exclusion constraint');
        err.code = '23P01';
        throw err;
      }
      const updated = { ...cur, validTo: new Date(closeAt).toISOString() };
      tables.set(id, updated);
      return updated;
    },
    async upsertRules(tableId, items) {
      const existing = [...(rules.get(tableId) || [])];
      for (const item of items) {
        const idx = existing.findIndex(
          (r) =>
            r.readerGroup === item.readerGroup &&
            r.paperSize === item.paperSize &&
            r.color === item.color &&
            r.sides === item.sides
        );
        const row = {
          id: idx >= 0 ? existing[idx].id : `rule-${existing.length + 1}`,
          tableId,
          ...item,
        };
        if (idx >= 0) existing[idx] = row;
        else existing.push(row);
      }
      rules.set(tableId, existing);
      return existing;
    },
    async findEffectiveRule({ readerGroup, paperSize, color, sides, at }) {
      const atMs = new Date(at).getTime();
      for (const t of tables.values()) {
        const fromMs = new Date(t.validFrom).getTime();
        const toMs = t.validTo ? new Date(t.validTo).getTime() : Number.POSITIVE_INFINITY;
        if (fromMs <= atMs && atMs < toMs) {
          const match = (rules.get(t.id) || []).find(
            (r) => r.readerGroup === readerGroup && r.paperSize === paperSize && r.color === color && r.sides === sides
          );
          if (match) return match;
        }
      }
      return null;
    },
    async insertSnapshot(data) {
      const snap = { id: `snap-${snapshots.length + 1}`, ...data };
      snapshots.push(snap);
      return snap;
    },
  };

  // Wrap mockRepo with the same 23P01 -> PRICE_TABLE_OVERLAP mapping contract via repo or service?
  // Note: priceRepo maps 23P01 -> PRICE_TABLE_OVERLAP. Let's test BOTH real priceRepo error mapping and service logic!
  return { mockRepo, tables, rules, snapshots, audits };
}

test('priceSchemas: kiểm tra validate bảng giá & báo giá', () => {
  const validQuote = quotePriceSchema.parse({
    userId: USER_ID,
    userGroup: 'student',
    paperSize: 'a4',
    color: 'COLOR',
    duplex: true,
    freeSheets: 5,
    paidSheets: 0,
  });
  assert.equal(validQuote.userGroup, 'STUDENT');
  assert.equal(validQuote.paperSize, 'A4');
  assert.equal(validQuote.paidSheets, 0);

  assert.throws(() =>
    quotePriceSchema.parse({
      userId: USER_ID,
      userGroup: 'STUDENT',
      paperSize: 'A4',
      color: 'BW',
      duplex: false,
      freeSheets: -1,
      paidSheets: 1,
    })
  );

  assert.throws(() => updatePriceTableSchema.parse({}));
  assert.ok(createPriceTableSchema.parse({ version: 'v2.0', validFrom: '2026-06-01T00:00:00Z' }));

  // listPriceTablesQuerySchema active preprocessing branches
  assert.equal(listPriceTablesQuerySchema.parse({}).active, undefined);
  assert.equal(listPriceTablesQuerySchema.parse({ active: '' }).active, undefined);
  assert.equal(listPriceTablesQuerySchema.parse({ active: true }).active, true);
  assert.equal(listPriceTablesQuerySchema.parse({ active: '1' }).active, true);
  assert.equal(listPriceTablesQuerySchema.parse({ active: 'true' }).active, true);
  assert.equal(listPriceTablesQuerySchema.parse({ active: false }).active, false);
  assert.equal(listPriceTablesQuerySchema.parse({ active: '0' }).active, false);
  assert.equal(listPriceTablesQuerySchema.parse({ active: 'false' }).active, false);
  assert.throws(() => listPriceTablesQuerySchema.parse({ active: 'invalid-bool' }));

  // priceRuleItemSchema & quotePriceSchema error branches
  assert.throws(() =>
    priceRuleItemSchema.parse({ readerGroup: 'GUEST', paperSize: 'A4', color: false, sides: 1, unitPrice: 500 })
  );
  assert.throws(() =>
    priceRuleItemSchema.parse({ readerGroup: 'STUDENT', paperSize: 'A5', color: false, sides: 1, unitPrice: 500 })
  );
  assert.throws(() =>
    priceRuleItemSchema.parse({ readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 3, unitPrice: 500 })
  );
  assert.throws(() =>
    quotePriceSchema.parse({
      userId: USER_ID,
      paperSize: 'A5',
      color: 'INVALID',
      duplex: false,
      paidSheets: 1,
    })
  );
  assert.equal(
    quotePriceSchema.parse({ userId: USER_ID, paperSize: 'A4', color: true, duplex: false, paidSheets: 1 }).color,
    true
  );
});

test('priceRepo: bắt SQLSTATE 23P01 -> 409 PRICE_TABLE_OVERLAP và 23505 -> 409 DUPLICATE_PRICE_TABLE_VERSION, upsertRules dùng ON CONFLICT không DELETE', async () => {
  const fakeOverlapClient = {
    async query() {
      const err = new Error('gist conflict');
      err.code = '23P01';
      throw err;
    },
  };
  await assert.rejects(
    () => priceRepo.insertTable({ version: 'v-overlap', validFrom: new Date(), validTo: null }, fakeOverlapClient),
    (err) => err.status === 409 && err.code === 'PRICE_TABLE_OVERLAP'
  );
  await assert.rejects(
    () => priceRepo.updateTable(TABLE_ID_1, { validTo: null }, fakeOverlapClient),
    (err) => err.status === 409 && err.code === 'PRICE_TABLE_OVERLAP'
  );
  await assert.rejects(
    () => priceRepo.closeTable(TABLE_ID_1, new Date(), fakeOverlapClient),
    (err) => err.status === 409 && err.code === 'PRICE_TABLE_OVERLAP'
  );

  const fakeDupClient = {
    async query() {
      const err = new Error('unique violation');
      err.code = '23505';
      throw err;
    },
  };
  await assert.rejects(
    () => priceRepo.insertTable({ version: 'v1.0-default', validFrom: new Date() }, fakeDupClient),
    (err) => err.status === 409 && err.code === 'DUPLICATE_PRICE_TABLE_VERSION'
  );

  const queries = [];
  const fakeUpsertClient = {
    async query(sql, params) {
      queries.push({ sql, params });
      return {
        rows: [
          {
            id: 'r1',
            table_id: params[0],
            reader_group: params[1],
            paper_size: params[2],
            color: params[3],
            sides: params[4],
            unit_price: String(params[5]),
          },
        ],
      };
    },
  };
  const upserted = await priceRepo.upsertRules(
    TABLE_ID_1,
    [{ readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1, unitPrice: 600 }],
    fakeUpsertClient
  );
  assert.equal(upserted[0].unitPrice, 600);
  assert.match(queries[0].sql, /ON CONFLICT \(table_id, reader_group, paper_size, color, sides\)\s+DO UPDATE/i);
  assert.doesNotMatch(queries[0].sql, /\bDELETE\b/i);
});

test('PriceService (UC-40): khoảng liền kề hợp lệ, chặn validTo <= validFrom, closeAt <= validFrom, upsert rules & quote paidSheets=0', async () => {
  const env = createInMemoryPriceEnv();
  const service = createPriceService({
    priceRepo: env.mockRepo,
    auditService: {
      async record(entry) {
        env.audits.push(entry);
        return entry;
      },
    },
    runInTx: async (fn) => fn({}),
  });

  // 1. Tạo bảng giá không hợp lệ validTo <= validFrom -> 422 INVALID_DATE_RANGE
  await assert.rejects(
    () =>
      service.createTable(
        {
          version: 'v-bad',
          validFrom: new Date('2026-06-01T00:00:00Z'),
          validTo: new Date('2026-06-01T00:00:00Z'),
        },
        { user: { id: ADMIN_ID } }
      ),
    (err) => err.status === 422 && err.code === 'INVALID_DATE_RANGE'
  );

  // 2. Tạo bảng giá v1 [2026-01-01, 2026-06-01) kèm rules
  const t1 = await service.createTable(
    {
      version: 'v1.0',
      name: 'Học kỳ 2',
      validFrom: new Date('2026-01-01T00:00:00Z'),
      validTo: new Date('2026-06-01T00:00:00Z'),
      rules: [
        { readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1, unitPrice: 500 },
        { readerGroup: 'STUDENT', paperSize: 'A4', color: true, sides: 2, unitPrice: 3000 },
      ],
    },
    { user: { id: ADMIN_ID }, requestId: 'req-1' }
  );
  assert.equal(t1.rules.length, 2);

  // 3. Tạo bảng giá v2 liền kề [2026-06-01, null) -> thành công (không chồng lấn)
  const t2 = await service.createTable(
    {
      version: 'v2.0',
      validFrom: new Date('2026-06-01T00:00:00Z'),
      validTo: null,
      rules: [{ readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1, unitPrice: 700 }],
    },
    { user: { id: ADMIN_ID }, requestId: 'req-2' }
  );
  assert.equal(t2.version, 'v2.0');

  // 4. Đóng bảng giá với closeAt <= validFrom -> 422 INVALID_DATE_RANGE
  await assert.rejects(
    () => service.closeTable(t2.id, { closeAt: new Date('2026-05-31T23:59:59Z') }, { user: { id: ADMIN_ID } }),
    (err) => err.status === 422 && err.code === 'INVALID_DATE_RANGE'
  );

  // 5. Đóng bảng giá v2 hợp lệ
  const closed = await service.closeTable(
    t2.id,
    { closeAt: new Date('2026-12-31T00:00:00Z') },
    { user: { id: ADMIN_ID } }
  );
  assert.equal(closed.validTo, '2026-12-31T00:00:00.000Z');

  // 6. Upsert cập nhật giá không xóa
  const updated = await service.upsertRules(
    t1.id,
    { rules: [{ readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1, unitPrice: 550 }] },
    { user: { id: ADMIN_ID } }
  );
  assert.equal(updated.rules.find((r) => !r.color && r.sides === 1).unitPrice, 550);

  // 7. Báo giá tại thời điểm hiệu lực v1, bao gồm paidSheets: 0
  const q1 = await service.quotePrice({
    userId: USER_ID,
    userGroup: 'STUDENT',
    paperSize: 'A4',
    color: 'COLOR',
    duplex: true,
    freeSheets: 2,
    paidSheets: 4,
    at: new Date('2026-03-01T00:00:00Z'),
  });
  assert.equal(q1.unitPrice, 3000);
  assert.equal(q1.total, 12000);
  assert.ok(q1.priceSnapshotId);

  const qFreeOnly = await service.quotePrice({
    userId: USER_ID,
    userGroup: 'STUDENT',
    paperSize: 'A4',
    color: 'BW',
    duplex: false,
    freeSheets: 10,
    paidSheets: 0,
    at: new Date('2026-03-01T00:00:00Z'),
  });
  assert.equal(qFreeOnly.unitPrice, 550);
  assert.equal(qFreeOnly.total, 0);

  // 8. Không tìm thấy bảng giá tại thời điểm ngoài hiệu lực -> 404 PRICE_RULE_NOT_FOUND
  await assert.rejects(
    () =>
      service.quotePrice({
        userId: USER_ID,
        userGroup: 'STUDENT',
        paperSize: 'A4',
        color: 'BW',
        duplex: false,
        freeSheets: 0,
        paidSheets: 1,
        at: new Date('2027-01-01T00:00:00Z'),
      }),
    (err) => err.status === 404 && err.code === 'PRICE_RULE_NOT_FOUND'
  );
});

test('Price routes HTTP: phân quyền ADMIN + 2FA, X-Service-Token cho /prices/quote, map 409 PRICE_TABLE_OVERLAP', async () => {
  const auth = createAuthMiddleware({
    jwtSecret: JWT_SECRET,
    serviceToken: SERVICE_TOKEN,
    staffMfaRequired: true,
  });

  const fakePriceService = {
    async listTables() {
      return { items: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 } };
    },
    async createTable() {
      const { AppError } = await import('../../core/errors.js');
      throw new AppError(409, 'PRICE_TABLE_OVERLAP', 'Chồng lấn');
    },
    async quotePrice(body) {
      return { priceSnapshotId: 'ps-1', unitPrice: 500, total: body.paidSheets * 500 };
    },
  };

  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use(createPriceRoutes({ auth, priceService: fakePriceService }));
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const nowSec = Math.floor(Date.now() / 1000);

  const adminNoMfa = jwt.sign(
    { sub: ADMIN_ID, role: 'ADMIN', typ: 'access', mfa: false, staff_since: nowSec },
    JWT_SECRET
  );
  const librarianTok = jwt.sign(
    { sub: LIBRARIAN_ID, role: 'LIBRARIAN', typ: 'access', mfa: true, staff_since: nowSec },
    JWT_SECRET
  );
  const adminTok = jwt.sign(
    { sub: ADMIN_ID, role: 'ADMIN', typ: 'access', mfa: true, staff_since: nowSec },
    JWT_SECRET
  );

  try {
    // 1. Admin thiếu 2FA -> 401 MFA_REQUIRED
    const rNoMfa = await fetch(`${baseUrl}/prices/tables`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminNoMfa}` },
      body: JSON.stringify({ version: 'v2', validFrom: '2026-06-01T00:00:00Z' }),
    });
    assert.equal(rNoMfa.status, 401);
    assert.equal((await rNoMfa.json()).code, 'MFA_REQUIRED');

    // 2. Thủ thư chỉ được GET, bị chặn POST -> 403 FORBIDDEN
    const rLibGet = await fetch(`${baseUrl}/prices/tables`, {
      headers: { authorization: `Bearer ${librarianTok}` },
    });
    assert.equal(rLibGet.status, 200);

    const rLibPost = await fetch(`${baseUrl}/prices/tables`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${librarianTok}` },
      body: JSON.stringify({ version: 'v2', validFrom: '2026-06-01T00:00:00Z' }),
    });
    assert.equal(rLibPost.status, 403);

    // 3. Admin đủ 2FA gặp overlap -> 409 PRICE_TABLE_OVERLAP
    const rOverlap = await fetch(`${baseUrl}/prices/tables`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ version: 'v2', validFrom: '2026-06-01T00:00:00Z' }),
    });
    assert.equal(rOverlap.status, 409);
    assert.equal((await rOverlap.json()).code, 'PRICE_TABLE_OVERLAP');

    // 4. POST /prices/quote yêu cầu X-Service-Token
    const rQuoteNoTok = await fetch(`${baseUrl}/prices/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        userGroup: 'STUDENT',
        paperSize: 'A4',
        color: 'BW',
        duplex: false,
        freeSheets: 0,
        paidSheets: 3,
      }),
    });
    assert.equal(rQuoteNoTok.status, 401);

    const rQuoteOk = await fetch(`${baseUrl}/prices/quote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-token': SERVICE_TOKEN },
      body: JSON.stringify({
        userId: USER_ID,
        userGroup: 'STUDENT',
        paperSize: 'A4',
        color: 'BW',
        duplex: false,
        freeSheets: 0,
        paidSheets: 0,
      }),
    });
    assert.equal(rQuoteOk.status, 200);
    assert.deepEqual(await rQuoteOk.json(), { priceSnapshotId: 'ps-1', unitPrice: 500, total: 0 });
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('priceRepo: phủ đầy đủ listTables (active true/false/empty), findTableById/ForUpdate, updateTable fields, findEffectiveRule null, insertSnapshot & error mapping', async () => {
  const tableRow1 = {
    id: TABLE_ID_1,
    version: 'v1.0',
    name: null,
    description: null,
    valid_from: new Date('2026-01-01T00:00:00Z'),
    valid_to: null,
    created_by: null,
    created_at: null,
    updated_at: null,
  };
  const tableRow2 = {
    id: TABLE_ID_2,
    version: 'v2.0',
    name: 'Bảng 2',
    description: 'Mô tả',
    valid_from: new Date('2026-06-01T00:00:00Z'),
    valid_to: new Date('2026-12-31T00:00:00Z'),
    created_by: ADMIN_ID,
    created_at: new Date('2026-05-01T00:00:00Z'),
    updated_at: new Date('2026-05-01T00:00:00Z'),
  };
  const ruleRow1 = {
    id: 'rule-1',
    table_id: TABLE_ID_1,
    reader_group: 'STUDENT',
    paper_size: 'A4',
    color: false,
    sides: 1,
    unit_price: '500',
  };

  // 1. listTables active=true/false/undefined + empty + populated
  const listEmptyClient = {
    async query(sql) {
      if (sql.includes('COUNT(*)::int')) return { rowCount: 1, rows: [{ total: 0 }] };
      return { rowCount: 0, rows: [] };
    },
  };
  const emptyList = await priceRepo.listTables({ active: true, page: 1, pageSize: 10 }, listEmptyClient);
  assert.equal(emptyList.items.length, 0);

  const listQueries = [];
  const listFullClient = {
    async query(sql) {
      listQueries.push(sql);
      if (sql.includes('COUNT(*)::int')) return { rowCount: 1, rows: [{ total: 2 }] };
      if (sql.includes('FROM price_rule')) return { rowCount: 1, rows: [ruleRow1] };
      return { rowCount: 2, rows: [tableRow1, tableRow2] };
    },
  };
  const inactiveList = await priceRepo.listTables({ active: false }, listFullClient);
  assert.equal(inactiveList.items.length, 2);
  assert.equal(inactiveList.items[0].rules.length, 1);
  assert.equal(inactiveList.items[1].rules.length, 0);
  assert.match(listQueries[0], /valid_from > now\(\)/);

  const allList = await priceRepo.listTables({}, listFullClient);
  assert.equal(allList.items.length, 2);

  // 2. findTableById, findTableByIdForUpdate, findEffectiveRule (null & found)
  const emptyClient = {
    async query() {
      return { rowCount: 0, rows: [] };
    },
  };
  assert.equal(await priceRepo.findTableById(TABLE_ID_1, emptyClient), null);
  assert.equal(await priceRepo.findTableByIdForUpdate(TABLE_ID_1, emptyClient), null);
  assert.equal(
    await priceRepo.findEffectiveRule({ readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1 }, emptyClient),
    null
  );
  assert.equal(await priceRepo.updateTable(TABLE_ID_1, { name: 'x' }, emptyClient), null);
  assert.equal(await priceRepo.closeTable(TABLE_ID_1, new Date(), emptyClient), null);

  const foundClient = {
    async query(sql) {
      if (sql.includes('JOIN price_rule') || sql.includes('FROM price_rule')) {
        return { rowCount: 1, rows: [ruleRow1] };
      }
      return { rowCount: 1, rows: [tableRow2] };
    },
  };
  const foundTable = await priceRepo.findTableById(TABLE_ID_2, foundClient);
  assert.equal(foundTable.version, 'v2.0');
  assert.equal(foundTable.rules.length, 1);
  const foundForUpdate = await priceRepo.findTableByIdForUpdate(TABLE_ID_2, foundClient);
  assert.equal(foundForUpdate.id, TABLE_ID_2);

  const effRule = await priceRepo.findEffectiveRule(
    { readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1 },
    foundClient
  );
  assert.equal(effRule.unitPrice, 500);

  // 3. updateTable với tất cả optional fields + insertTable nullish + 23514 / unknown error
  const updatedTable = await priceRepo.updateTable(
    TABLE_ID_2,
    {
      version: 'v2.1',
      name: 'Mới',
      description: 'Mô tả mới',
      validFrom: new Date('2026-06-02T00:00:00Z'),
      validTo: null,
    },
    foundClient
  );
  assert.equal(updatedTable.id, TABLE_ID_2);

  const insertedTable = await priceRepo.insertTable(
    { version: 'v3', validFrom: new Date('2027-01-01T00:00:00Z') },
    foundClient
  );
  assert.equal(insertedTable.id, TABLE_ID_2);

  const checkErrClient = {
    async query() {
      const e = new Error('check range');
      e.code = '23514';
      throw e;
    },
  };
  await assert.rejects(
    () => priceRepo.insertTable({ version: 'v-bad', validFrom: new Date() }, checkErrClient),
    (err) => err.status === 422 && err.code === 'INVALID_DATE_RANGE'
  );

  const rawErrClient = {
    async query() {
      const e = new Error('db fail');
      e.code = '57P01';
      throw e;
    },
  };
  await assert.rejects(
    () => priceRepo.insertTable({ version: 'v-raw', validFrom: new Date() }, rawErrClient),
    (err) => err.code === '57P01'
  );

  // 4. insertSnapshot (used_at null vs Date)
  const snapClient = {
    async query() {
      return {
        rowCount: 1,
        rows: [
          {
            id: 'snap-1',
            rule_id: 'rule-1',
            user_id: USER_ID,
            amount: '0',
            billable_sheets: 0,
            expires_at: new Date('2026-06-01T00:15:00Z'),
            used_at: new Date('2026-06-01T00:05:00Z'),
          },
        ],
      };
    },
  };
  const snap = await priceRepo.insertSnapshot(
    { ruleId: 'rule-1', userId: USER_ID, amount: 0, billableSheets: 0, expiresAt: new Date() },
    snapClient
  );
  assert.equal(snap.amount, 0);
  assert.ok(snap.usedAt);
});

test('PriceService & Routes: phủ đủ nhánh 404 (getTable/updateTable/closeTable/upsertRules), updateTable, quotePrice errors & toàn bộ HTTP routes', async () => {
  const env = createInMemoryPriceEnv();
  // Service không truyền auditService để phủ nhánh optional auditService
  const bareService = createPriceService({
    priceRepo: env.mockRepo,
    runInTx: async (fn) => fn({}),
  });

  // 404 branches
  await assert.rejects(
    () => bareService.getTable(TABLE_ID_1),
    (err) => err.status === 404 && err.code === 'PRICE_TABLE_NOT_FOUND'
  );
  await assert.rejects(
    () => bareService.updateTable(TABLE_ID_1, { name: 'A' }),
    (err) => err.status === 404 && err.code === 'PRICE_TABLE_NOT_FOUND'
  );
  await assert.rejects(
    () => bareService.closeTable(TABLE_ID_1),
    (err) => err.status === 404 && err.code === 'PRICE_TABLE_NOT_FOUND'
  );
  await assert.rejects(
    () => bareService.upsertRules(TABLE_ID_1, { rules: [] }),
    (err) => err.status === 404 && err.code === 'PRICE_TABLE_NOT_FOUND'
  );

  // createTable without rules & without auditService, then getTable, updateTable, closeTable (default closeAt), upsertRules
  const created = await bareService.createTable({
    version: 'v-bare',
    validFrom: new Date('2025-01-01T00:00:00Z'),
  });
  assert.equal((await bareService.getTable(created.id)).id, created.id);
  assert.equal((await bareService.listTables({})).items.length, 1);

  await assert.rejects(
    () => bareService.updateTable(created.id, { validTo: new Date('2024-01-01T00:00:00Z') }),
    (err) => err.status === 422 && err.code === 'INVALID_DATE_RANGE'
  );
  const upd = await bareService.updateTable(created.id, { name: 'Updated', validTo: null });
  assert.equal(upd.name, 'Updated');

  const closedDefault = await bareService.closeTable(created.id);
  assert.ok(closedDefault.validTo);

  const upserted = await bareService.upsertRules(created.id, {
    rules: [{ readerGroup: 'STUDENT', paperSize: 'A4', color: true, sides: 1, unitPrice: 2000 }],
  });
  assert.equal(upserted.rules.length, 1);

  // quotePrice negative validation & color boolean + at default
  await assert.rejects(
    () => bareService.quotePrice({ userId: USER_ID, paperSize: 'A4', color: false, duplex: false, freeSheets: -1, paidSheets: 1 }),
    (err) => err.status === 400 && err.code === 'BAD_REQUEST'
  );
  const qBool = await bareService.quotePrice({
    userId: USER_ID,
    paperSize: 'A4',
    color: true,
    duplex: false,
    paidSheets: 2,
    at: new Date('2025-06-01T00:00:00Z'),
  });
  assert.equal(qBool.total, 4000);

  // Full HTTP routes coverage with real PriceService (including default createPriceRoutes instantiation)
  const auth = createAuthMiddleware({ jwtSecret: JWT_SECRET, serviceToken: SERVICE_TOKEN, staffMfaRequired: true });
  const defaultRouter = createPriceRoutes({ auth, auditService: { async record() {} } });
  assert.ok(defaultRouter);

  const fullService = createPriceService({
    priceRepo: env.mockRepo,
    auditService: {
      async record(e) {
        env.audits.push(e);
        return e;
      },
    },
    runInTx: async (fn) => fn({}),
  });
  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use(createPriceRoutes({ auth, priceService: fullService }));
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const adminTok = jwt.sign(
    { sub: ADMIN_ID, role: 'ADMIN', typ: 'access', mfa: true, staff_since: nowSec },
    JWT_SECRET
  );

  try {
    const rCreate = await fetch(`${baseUrl}/prices/tables`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({
        version: 'v-http-1',
        validFrom: '2027-01-01T00:00:00Z',
        validTo: '2027-06-01T00:00:00Z',
      }),
    });
    assert.equal(rCreate.status, 201);
    const createdHttp = await rCreate.json();

    const rGet = await fetch(`${baseUrl}/prices/tables/${createdHttp.id}`, {
      headers: { 'x-service-token': SERVICE_TOKEN },
    });
    assert.equal(rGet.status, 200);

    const rPatch = await fetch(`${baseUrl}/prices/tables/${createdHttp.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ name: 'HTTP Patch' }),
    });
    assert.equal(rPatch.status, 200);

    const rPutRules = await fetch(`${baseUrl}/prices/tables/${createdHttp.id}/rules`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({
        rules: [{ readerGroup: 'STUDENT', paperSize: 'A4', color: false, sides: 1, unitPrice: 500 }],
      }),
    });
    assert.equal(rPutRules.status, 200);

    const rClose = await fetch(`${baseUrl}/prices/tables/${createdHttp.id}/close`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ closeAt: '2027-03-01T00:00:00Z' }),
    });
    assert.equal(rClose.status, 200);
    assert.equal((await rClose.json()).validTo, '2027-03-01T00:00:00.000Z');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
