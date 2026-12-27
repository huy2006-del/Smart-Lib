import { Router } from 'express';
import { withTransaction } from '../../core/db.js';
import { asyncHandler } from '../../core/errors.js';
import { validate } from '../../core/middleware/validate.js';
import { priceRepo } from '../data/priceRepo.js';
import {
  closePriceTableSchema,
  createPriceTableSchema,
  listPriceTablesQuerySchema,
  priceTableIdParamSchema,
  quotePriceSchema,
  updatePriceTableSchema,
  upsertPriceRulesSchema,
} from '../domain/priceSchemas.js';
import { createPriceService } from '../domain/priceService.js';

/**
 * [TV2] UC-40 Quản lý bảng giá (EXCLUDE USING gist) & UC-12/SQ-03 Báo giá lệnh in (POST /prices/quote).
 */
export function createPriceRoutes({ auth, auditService, priceService: injectedPriceService, runInTx }) {
  const router = Router();
  const priceService =
    injectedPriceService ||
    createPriceService({
      priceRepo,
      auditService,
      runInTx: runInTx || withTransaction,
    });

  router.get(
    '/prices/tables',
    auth.requireServiceOrStaff('LIBRARIAN', 'ADMIN', 'ACCOUNTANT', 'SUPPORT_L2'),
    validate(listPriceTablesQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await priceService.listTables(req.query);
      return res.json(result);
    })
  );

  router.get(
    '/prices/tables/:id',
    auth.requireServiceOrStaff('LIBRARIAN', 'ADMIN', 'ACCOUNTANT', 'SUPPORT_L2'),
    validate(priceTableIdParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const table = await priceService.getTable(req.params.id);
      return res.json(table);
    })
  );

  router.post(
    '/prices/tables',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(createPriceTableSchema, 'body'),
    asyncHandler(async (req, res) => {
      const created = await priceService.createTable(req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.status(201).json(created);
    })
  );

  router.patch(
    '/prices/tables/:id',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(priceTableIdParamSchema, 'params'),
    validate(updatePriceTableSchema, 'body'),
    asyncHandler(async (req, res) => {
      const updated = await priceService.updateTable(req.params.id, req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  router.post(
    '/prices/tables/:id/close',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(priceTableIdParamSchema, 'params'),
    validate(closePriceTableSchema, 'body'),
    asyncHandler(async (req, res) => {
      const closed = await priceService.closeTable(req.params.id, req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(closed);
    })
  );

  router.put(
    '/prices/tables/:id/rules',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(priceTableIdParamSchema, 'params'),
    validate(upsertPriceRulesSchema, 'body'),
    asyncHandler(async (req, res) => {
      const updated = await priceService.upsertRules(req.params.id, req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  router.post(
    '/prices/quote',
    auth.requireServiceToken,
    validate(quotePriceSchema, 'body'),
    asyncHandler(async (req, res) => {
      const quote = await priceService.quotePrice(req.body);
      return res.json(quote);
    })
  );

  return router;
}
