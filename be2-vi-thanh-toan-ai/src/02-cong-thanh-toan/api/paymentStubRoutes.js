import { Router } from 'express';
import { withTransaction } from '../../core/db.js';
import { AppError, asyncHandler } from '../../core/errors.js';
import { readIdempotencyKey } from '../../core/idempotency.js';
import { validate } from '../../core/middleware/validate.js';
import { paymentRepo } from '../data/paymentRepo.js';
import {
  createPaymentSchema,
  listPaymentsQuerySchema,
  paymentRefParamSchema,
  retryPaymentSchema,
  sandboxSimulateSchema,
  webhookPaymentSchema,
} from '../domain/paymentSchemas.js';
import { createPaymentService } from '../domain/paymentService.js';
import { createSandboxGateway } from '../domain/providers/sandboxGateway.js';

/**
 * [TV2] UC-15 Thanh toán MoMo/VietQR, thanh toán lại (retry), webhook IPN & SQ-05 callback BE 1.
 */
export function createPaymentRoutes({
  config,
  auth,
  be1Client,
  auditService,
  paymentService: injectedPaymentService,
  gateway,
  runInTx,
}) {
  const router = Router();
  const paymentService =
    injectedPaymentService ||
    createPaymentService({
      paymentRepo,
      gateway: gateway || createSandboxGateway(),
      be1Client,
      auditService,
      config,
      runInTx: runInTx || withTransaction,
    });

  function requireServiceOrReaderOrStaff(req, res, next) {
    if (req.get('x-service-token')) {
      return auth.requireServiceToken(req, res, next);
    }
    return auth.requireAuth(req, res, (authErr) => {
      if (authErr) return next(authErr);
      if (req.user.isStaff) {
        return auth.requireStaff(req, res, next);
      }
      return next();
    });
  }

  router.post(
    '/payments',
    auth.requireServiceToken,
    validate(createPaymentSchema, 'body'),
    asyncHandler(async (req, res) => {
      const idempotencyKey = readIdempotencyKey(req, true);
      const result = await paymentService.createPayment(req.body, {
        idempotencyKey,
        requestId: req.id,
        ip: req.ip,
      });
      if (result.replayed) {
        res.set('Idempotent-Replayed', 'true');
      }
      return res.status(result.statusCode).json(result.body);
    })
  );

  router.post(
    '/payments/:paymentRef/retry',
    requireServiceOrReaderOrStaff,
    validate(paymentRefParamSchema, 'params'),
    validate(retryPaymentSchema, 'body'),
    asyncHandler(async (req, res) => {
      const idempotencyKey = readIdempotencyKey(req, true);
      const result = await paymentService.retryPayment(req.params.paymentRef, req.body, {
        user: req.user,
        isInternalService: Boolean(req.isInternalService),
        idempotencyKey,
        requestId: req.id,
        ip: req.ip,
      });
      if (result.replayed) {
        res.set('Idempotent-Replayed', 'true');
      }
      return res.status(result.statusCode).json(result.body);
    })
  );

  router.get(
    '/payments',
    requireServiceOrReaderOrStaff,
    validate(listPaymentsQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await paymentService.listPayments(req.query, {
        user: req.user,
        isInternalService: Boolean(req.isInternalService),
      });
      return res.json(result);
    })
  );

  router.get(
    '/payments/:paymentRef',
    requireServiceOrReaderOrStaff,
    validate(paymentRefParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const payment = await paymentService.getPayment(req.params.paymentRef, {
        user: req.user,
        isInternalService: Boolean(req.isInternalService),
      });
      return res.json(payment);
    })
  );

  router.post(
    '/payments/webhooks/momo',
    validate(webhookPaymentSchema, 'body'),
    asyncHandler(async (req, res) => {
      const signature = req.get('x-signature') || req.body.signature || '';
      const result = await paymentService.handleWebhook('MOMO', req.body, signature, {
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(result);
    })
  );

  router.post(
    '/payments/webhooks/vietqr',
    validate(webhookPaymentSchema, 'body'),
    asyncHandler(async (req, res) => {
      const signature = req.get('x-signature') || req.body.signature || '';
      const result = await paymentService.handleWebhook('VIETQR', req.body, signature, {
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(result);
    })
  );

  if (!config?.isProduction && process.env.NODE_ENV !== 'production') {
    router.post(
      '/payments/:paymentRef/sandbox-simulate',
      requireServiceOrReaderOrStaff,
      validate(paymentRefParamSchema, 'params'),
      validate(sandboxSimulateSchema, 'body'),
      asyncHandler(async (req, res) => {
        if (config?.isProduction || process.env.NODE_ENV === 'production') {
          throw new AppError(403, 'SANDBOX_DISABLED', 'Không được phép giả lập thanh toán ở production');
        }
        const result = await paymentService.sandboxSimulate(req.params.paymentRef, req.body, {
          requestId: req.id,
          ip: req.ip,
        });
        return res.json(result);
      })
    );
  }

  return router;
}
