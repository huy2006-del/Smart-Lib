import { Router } from 'express';
import { asyncHandler } from '../../core/errors.js';
import { readIdempotencyKey } from '../../core/idempotency.js';
import { validate } from '../../core/middleware/validate.js';
import {
  auditAlertsQuerySchema,
  auditIdParamSchema,
  createAuditLogSchema,
  listAuditLogsQuerySchema,
} from '../domain/auditSchemas.js';

/**
 * [TV1] UC-48 — Nhật ký kiểm toán (audit_log) & cảnh báo bất thường.
 *  - POST /audit-logs: khớp 100% BE 1 `audit.py` + `http.py` (kèm Idempotency-Key chống trùng outbox).
 *  - GET /audit-logs, /alerts, /:id: chỉ ADMIN đã qua 2FA (mfa: true).
 */
export function createAuditRoutes({ auth, auditService }) {
  const router = Router();

  router.post(
    '/audit-logs',
    auth.requireServiceToken,
    validate(createAuditLogSchema, 'body'),
    asyncHandler(async (req, res) => {
      const idempotencyKey = readIdempotencyKey(req, false);
      const { record, replayed } = await auditService.recordWithMeta(req.body, {
        defaultSource: req.body.sourceService || 'BE1',
        requestId: req.id,
        idempotencyKey,
      });
      if (replayed) {
        res.setHeader('Idempotent-Replayed', 'true');
        return res.status(200).json(record);
      }
      return res.status(201).json(record);
    })
  );

  router.get(
    '/audit-logs/alerts',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(auditAlertsQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await auditService.getAlerts(req.query);
      return res.json(result);
    })
  );

  router.get(
    '/audit-logs',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(listAuditLogsQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await auditService.list(req.query);
      return res.json(result);
    })
  );

  router.get(
    '/audit-logs/:id',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(auditIdParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const record = await auditService.getById(req.params.id);
      return res.json(record);
    })
  );

  return router;
}
