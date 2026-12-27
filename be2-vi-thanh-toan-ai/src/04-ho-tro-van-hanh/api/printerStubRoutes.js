import { Router } from 'express';
import { AppError, asyncHandler } from '../../core/errors.js';
import { readIdempotencyKey } from '../../core/idempotency.js';
import { validate } from '../../core/middleware/validate.js';
import { printerRepo as defaultPrinterRepo } from '../data/printerRepo.js';
import {
  agentHeartbeatSchema,
  agentIdParamSchema,
  createPrinterSchema,
  dispatchJobSchema,
  dispatchPrinterIdParamSchema,
  forwardEventsSchema,
  listAgentsQuerySchema,
  listPrintersQuerySchema,
  printerIdParamSchema,
  printerQrParamSchema,
  registerAgentSchema,
  syncPrinterQrSchema,
  updatePrinterQrSchema,
  updatePrinterStatusSchema,
} from '../domain/printerSchemas.js';
import { createPrinterService } from '../domain/printerService.js';

/**
 * [TV4] Tuyến máy in & Site Agent (khớp BE 1 http.py, schemas.py & SPEC §4 M3).
 * Giữ nguyên chữ ký export `createPrinterRoutes(deps)` cho `src/04-ho-tro-van-hanh/api/routes.js`.
 */
export function createPrinterRoutes({
  auth,
  auditService,
  be1Client,
  printerRepo = defaultPrinterRepo,
  printerService: providedService,
  runInTx,
}) {
  const printerService =
    providedService ||
    createPrinterService({
      printerRepo,
      auditService,
      be1Client,
      runInTx,
    });

  function requireAgentOrServiceOrStaff(...allowedRoles) {
    const staffOrService = auth.requireServiceOrStaff(...allowedRoles);
    return async (req, res, next) => {
      const agentToken = req.get('x-agent-token');
      if (agentToken !== undefined) {
        try {
          const agent = await printerService.authenticateAgentToken(agentToken);
          if (!agent) {
            return next(new AppError(401, 'AGENT_TOKEN_INVALID', 'X-Agent-Token không hợp lệ'));
          }
          req.agent = agent;
          return next();
        } catch (err) {
          return next(err);
        }
      }
      return staffOrService(req, res, next);
    };
  }

  function requireAgentOrService() {
    return async (req, res, next) => {
      const agentToken = req.get('x-agent-token');
      if (agentToken !== undefined) {
        try {
          const agent = await printerService.authenticateAgentToken(agentToken);
          if (!agent) {
            return next(new AppError(401, 'AGENT_TOKEN_INVALID', 'X-Agent-Token không hợp lệ'));
          }
          req.agent = agent;
          return next();
        } catch (err) {
          return next(err);
        }
      }
      return auth.requireServiceToken(req, res, next);
    };
  }

  const router = Router();

  // ---------------- Site Agent ----------------

  router.post(
    '/agents/register',
    auth.requireServiceOrStaff('ADMIN'),
    validate(registerAgentSchema, 'body'),
    asyncHandler(async (req, res) => {
      const result = await printerService.registerAgent(req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.status(201).json(result);
    })
  );

  router.post(
    '/agents/heartbeat',
    requireAgentOrServiceOrStaff('ADMIN'),
    validate(agentHeartbeatSchema, 'body'),
    asyncHandler(async (req, res) => {
      const targetAgentId = req.agent?.id || req.body.agentId;
      if (!targetAgentId) {
        throw new AppError(400, 'AGENT_ID_REQUIRED', 'Thiếu agentId hoặc X-Agent-Token');
      }
      const result = await printerService.heartbeat(targetAgentId, req.body, {
        agent: req.agent,
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(result);
    })
  );

  router.post(
    '/agents/:id/heartbeat',
    requireAgentOrServiceOrStaff('ADMIN'),
    validate(agentIdParamSchema, 'params'),
    validate(agentHeartbeatSchema, 'body'),
    asyncHandler(async (req, res) => {
      const result = await printerService.heartbeat(req.params.id, req.body, {
        agent: req.agent,
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(result);
    })
  );

  router.post(
    '/agents/:id/events',
    requireAgentOrService(),
    validate(agentIdParamSchema, 'params'),
    validate(forwardEventsSchema, 'body'),
    asyncHandler(async (req, res) => {
      const result = await printerService.forwardEvents(
        { agentId: req.params.id, events: req.body.events },
        { agent: req.agent, requestId: req.id }
      );
      return res.json(result);
    })
  );

  router.get(
    '/agents',
    auth.requireServiceOrStaff('ADMIN', 'LIBRARIAN', 'SUPPORT_L2'),
    validate(listAgentsQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await printerService.listAgents(req.query);
      return res.json(result);
    })
  );

  router.get(
    '/agents/:id',
    auth.requireServiceOrStaff('ADMIN', 'LIBRARIAN', 'SUPPORT_L2'),
    validate(agentIdParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const result = await printerService.getAgentById(req.params.id);
      return res.json(result);
    })
  );

  // ---------------- Printers & QR SLP1.* ----------------

  router.get(
    '/printers/by-qr/:qr',
    auth.requireServiceToken,
    validate(printerQrParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const printer = await printerService.getPrinterByQr(req.params.qr);
      return res.json(printer);
    })
  );

  router.post(
    '/printers/sync-qr',
    auth.requireServiceOrStaff('ADMIN'),
    validate(syncPrinterQrSchema, 'body'),
    asyncHandler(async (req, res) => {
      const result = await printerService.syncPrinterQrs(req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(result);
    })
  );

  router.post(
    '/printers/events',
    requireAgentOrService(),
    validate(forwardEventsSchema, 'body'),
    asyncHandler(async (req, res) => {
      const result = await printerService.forwardEvents(
        { agentId: req.agent?.id || null, events: req.body.events },
        { agent: req.agent, requestId: req.id }
      );
      return res.json(result);
    })
  );

  router.post(
    '/printers',
    auth.requireServiceOrStaff('ADMIN'),
    validate(createPrinterSchema, 'body'),
    asyncHandler(async (req, res) => {
      const printer = await printerService.createPrinter(req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.status(201).json(printer);
    })
  );

  router.get(
    '/printers',
    auth.requireServiceOrStaff('LIBRARIAN', 'ADMIN', 'SUPPORT_L2', 'ACCOUNTANT'),
    validate(listPrintersQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await printerService.listPrinters(req.query);
      return res.json(result);
    })
  );

  router.patch(
    '/printers/:id/status',
    requireAgentOrServiceOrStaff('ADMIN', 'SUPPORT_L2', 'LIBRARIAN'),
    validate(printerIdParamSchema, 'params'),
    validate(updatePrinterStatusSchema, 'body'),
    asyncHandler(async (req, res) => {
      const updated = await printerService.updatePrinterStatus(req.params.id, req.body, {
        agent: req.agent,
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  router.patch(
    '/printers/:id/qr',
    auth.requireServiceOrStaff('ADMIN'),
    validate(printerIdParamSchema, 'params'),
    validate(updatePrinterQrSchema, 'body'),
    asyncHandler(async (req, res) => {
      const updated = await printerService.updatePrinterQr(req.params.id, req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  router.post(
    '/printers/:printerId/jobs',
    auth.requireServiceToken,
    validate(dispatchPrinterIdParamSchema, 'params'),
    validate(dispatchJobSchema, 'body'),
    asyncHandler(async (req, res) => {
      const idempotencyKey = readIdempotencyKey(req, true);
      const result = await printerService.dispatchPrintJob(req.params.printerId, req.body, {
        idempotencyKey,
      });
      if (result.replayed) {
        res.setHeader('Idempotent-Replayed', 'true');
      }
      return res.status(result.statusCode).json(result.body);
    })
  );

  return router;
}
