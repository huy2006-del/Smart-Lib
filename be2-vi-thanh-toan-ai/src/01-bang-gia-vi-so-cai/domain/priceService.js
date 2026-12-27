import { withTransaction } from '../../core/db.js';
import { AppError } from '../../core/errors.js';

const QUOTE_TTL_MS = 15 * 60 * 1000;

function assertValidRange(validFrom, validTo) {
  if (validTo !== null && validTo !== undefined) {
    if (new Date(validTo).getTime() <= new Date(validFrom).getTime()) {
      throw new AppError(422, 'INVALID_DATE_RANGE', 'Thời điểm kết thúc (validTo) phải sau thời điểm bắt đầu (validFrom)');
    }
  }
}

export class PriceService {
  constructor({ priceRepo, auditService, runInTx = withTransaction }) {
    this.priceRepo = priceRepo;
    this.auditService = auditService;
    this.runInTx = runInTx;
  }

  async listTables(filters) {
    return this.priceRepo.listTables(filters);
  }

  async getTable(id) {
    const table = await this.priceRepo.findTableById(id);
    if (!table) {
      throw new AppError(404, 'PRICE_TABLE_NOT_FOUND', 'Không tìm thấy bảng giá');
    }
    return table;
  }

  async createTable(input, { user, requestId = null, ip = null } = {}) {
    assertValidRange(input.validFrom, input.validTo ?? null);

    return this.runInTx(async (client) => {
      const created = await this.priceRepo.insertTable(
        {
          version: input.version,
          name: input.name ?? null,
          description: input.description ?? null,
          validFrom: input.validFrom,
          validTo: input.validTo ?? null,
          createdBy: user?.id ?? null,
        },
        client
      );

      let rules = [];
      if (Array.isArray(input.rules) && input.rules.length > 0) {
        rules = await this.priceRepo.upsertRules(created.id, input.rules, client);
      }

      if (this.auditService) {
        await this.auditService.record(
          {
            actorId: user?.id ?? null,
            action: 'PRICE_TABLE_CREATED',
            targetType: 'PRICE_TABLE',
            targetId: created.id,
            after: { ...created, rulesCount: rules.length },
            ip,
          },
          { defaultSource: 'BE2', requestId, client }
        );
      }

      return { ...created, rules };
    });
  }

  async updateTable(id, patch, { user, requestId = null, ip = null } = {}) {
    return this.runInTx(async (client) => {
      const existing = await this.priceRepo.findTableByIdForUpdate(id, client);
      if (!existing) {
        throw new AppError(404, 'PRICE_TABLE_NOT_FOUND', 'Không tìm thấy bảng giá');
      }

      const nextValidFrom = patch.validFrom ?? existing.validFrom;
      const nextValidTo = patch.validTo !== undefined ? patch.validTo : existing.validTo;
      assertValidRange(nextValidFrom, nextValidTo);

      await this.priceRepo.updateTable(id, patch, client);
      const updated = await this.priceRepo.findTableById(id, client);

      if (this.auditService) {
        await this.auditService.record(
          {
            actorId: user?.id ?? null,
            action: 'PRICE_TABLE_UPDATED',
            targetType: 'PRICE_TABLE',
            targetId: id,
            before: existing,
            after: updated,
            ip,
          },
          { defaultSource: 'BE2', requestId, client }
        );
      }

      return updated;
    });
  }

  async closeTable(id, { closeAt } = {}, { user, requestId = null, ip = null } = {}) {
    const effectiveCloseAt = closeAt ? new Date(closeAt) : new Date();

    return this.runInTx(async (client) => {
      const existing = await this.priceRepo.findTableByIdForUpdate(id, client);
      if (!existing) {
        throw new AppError(404, 'PRICE_TABLE_NOT_FOUND', 'Không tìm thấy bảng giá');
      }

      assertValidRange(existing.validFrom, effectiveCloseAt);

      await this.priceRepo.closeTable(id, effectiveCloseAt, client);
      const closed = await this.priceRepo.findTableById(id, client);

      if (this.auditService) {
        await this.auditService.record(
          {
            actorId: user?.id ?? null,
            action: 'PRICE_TABLE_CLOSED',
            targetType: 'PRICE_TABLE',
            targetId: id,
            before: existing,
            after: closed,
            ip,
          },
          { defaultSource: 'BE2', requestId, client }
        );
      }

      return closed;
    });
  }

  async upsertRules(id, { rules }, { user, requestId = null, ip = null } = {}) {
    return this.runInTx(async (client) => {
      const existing = await this.priceRepo.findTableById(id, client);
      if (!existing) {
        throw new AppError(404, 'PRICE_TABLE_NOT_FOUND', 'Không tìm thấy bảng giá');
      }

      await this.priceRepo.upsertRules(id, rules, client);
      const updated = await this.priceRepo.findTableById(id, client);

      if (this.auditService) {
        await this.auditService.record(
          {
            actorId: user?.id ?? null,
            action: 'PRICE_RULES_UPDATED',
            targetType: 'PRICE_TABLE',
            targetId: id,
            before: { rules: existing.rules },
            after: { rules: updated.rules },
            ip,
          },
          { defaultSource: 'BE2', requestId, client }
        );
      }

      return updated;
    });
  }

  async quotePrice(input) {
    const freeSheets = Number(input.freeSheets ?? 0);
    const paidSheets = Number(input.paidSheets);
    if (freeSheets < 0 || paidSheets < 0) {
      throw new AppError(400, 'BAD_REQUEST', 'Số tờ miễn phí và số tờ tính phí không được âm');
    }

    const colorBool = input.color === true || String(input.color).toUpperCase() === 'COLOR';
    const sides = input.duplex ? 2 : 1;
    const readerGroup = String(input.userGroup || 'STUDENT').toUpperCase();
    const at = input.at ? new Date(input.at) : new Date();

    const rule = await this.priceRepo.findEffectiveRule({
      readerGroup,
      paperSize: input.paperSize,
      color: colorBool,
      sides,
      at,
    });

    if (!rule) {
      throw new AppError(
        404,
        'PRICE_RULE_NOT_FOUND',
        `Không tìm thấy đơn giá hiệu lực cho (${readerGroup}, ${input.paperSize}, color=${colorBool}, sides=${sides})`
      );
    }

    const unitPrice = Number(rule.unitPrice);
    const total = unitPrice * paidSheets;
    const expiresAt = new Date(Date.now() + QUOTE_TTL_MS);

    const snapshot = await this.priceRepo.insertSnapshot({
      ruleId: rule.id,
      userId: input.userId,
      amount: total,
      billableSheets: paidSheets,
      expiresAt,
    });

    return {
      priceSnapshotId: snapshot.id,
      unitPrice,
      total,
    };
  }
}

export function createPriceService(deps) {
  return new PriceService(deps);
}
