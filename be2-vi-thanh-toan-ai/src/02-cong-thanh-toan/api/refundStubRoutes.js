import { Router } from 'express';
import { withTransaction } from '../../core/db.js';
import { asyncHandler } from '../../core/errors.js';
import { readIdempotencyKey } from '../../core/idempotency.js';
import { validate } from '../../core/middleware/validate.js';
import { approvalRepo } from '../../04-ho-tro-van-hanh/data/approvalRepo.js';
import { ledgerRepo } from '../data/ledgerRepo.js';
import { refundLimitRepo } from '../data/refundLimitRepo.js';
import { refundRepo } from '../data/refundRepo.js';
import { registerRefundApprovalHandlers } from '../domain/refundApprovalHandlers.js';
import { defaultRefundGatewayAdapter } from '../domain/refundGatewayAdapter.js';
import {
  createPaymentRefundSchema,
  createRefundLimitSchema,
  createRefundSchema,
  listRefundLimitsQuerySchema,
  listRefundsQuerySchema,
  paymentRefParamSchema,
  refundIdParamSchema,
  setRefundLimitSchema,
  staffIdParamSchema,
} from '../domain/refundSchemas.js';
import { createRefundService } from '../domain/refundService.js';

/**
 * [TV3] UC-33 Hoàn tiền lệnh in, quản trị hạn mức `refund_limit` & hợp đồng `POST /payments/:paymentRef/refunds` (SQ-07).
 */
export function createRefundRoutes(deps) {
  const { auth } = deps;
  const refundService =
    deps.refundService ||
    createRefundService({
      config: deps.config,
      be1Client: deps.be1Client,
      auditService: deps.auditService,
      approvalRepo: deps.approvalRepo || approvalRepo,
      refundRepo: deps.refundRepo || refundRepo,
      refundLimitRepo: deps.refundLimitRepo || refundLimitRepo,
      ledgerRepo: deps.ledgerRepo || ledgerRepo,
      refundGatewayAdapter: deps.refundGatewayAdapter || defaultRefundGatewayAdapter,
      runInTx: deps.runInTx || withTransaction,
    });

  // Đăng ký handlerRegistry ngay khi tạo router (không cần sửa app.js)
  registerRefundApprovalHandlers({
    refundService,
    be1Client: deps.be1Client,
  });

  const router = Router();

  // 1. BE 1 -> BE 2 (http.py): POST /payments/:paymentRef/refunds
  router.post(
    '/payments/:paymentRef/refunds',
    auth.requireServiceToken,
    validate(paymentRefParamSchema, 'params'),
    validate(createPaymentRefundSchema, 'body'),
    asyncHandler(async (req, res) => {
      const idempotencyKey = readIdempotencyKey(req, true);
      const result = await refundService.refundByPaymentRef(req.params.paymentRef, req.body, {
        idempotencyKey,
        requestId: req.id,
        ip: req.ip,
      });
      if (result.replayed) {
        res.set('Idempotent-Replayed', 'true');
        return res.status(200).json(result.body);
      }
      return res.status(result.statusCode).json(result.body);
    })
  );

  // 2. UC-33: Nhân sự tạo yêu cầu hoàn tiền (tự động hoặc chờ duyệt 202)
  router.post(
    '/refunds',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('LIBRARIAN', 'ACCOUNTANT', 'SUPPORT_L2', 'ADMIN'),
    validate(createRefundSchema, 'body'),
    asyncHandler(async (req, res) => {
      const idempotencyKey = readIdempotencyKey(req, false);
      const result = await refundService.createRefund(req.body, {
        user: req.user,
        idempotencyKey,
        requestId: req.id,
        ip: req.ip,
      });
      if (result.replayed) {
        res.set('Idempotent-Replayed', 'true');
        return res.status(200).json(result.body);
      }
      return res.status(result.statusCode).json(result.body);
    })
  );

  router.get(
    '/refunds',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('LIBRARIAN', 'ACCOUNTANT', 'SUPPORT_L2', 'ADMIN'),
    validate(listRefundsQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await refundService.listRefunds(req.query);
      return res.json(result);
    })
  );

  router.get(
    '/refunds/:id',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('LIBRARIAN', 'ACCOUNTANT', 'SUPPORT_L2', 'ADMIN'),
    validate(refundIdParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const refund = await refundService.getRefundById(req.params.id);
      return res.json(refund);
    })
  );

  // 3. Quản lý hạn mức refund_limit
  router.get(
    '/refund-limits/me',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('LIBRARIAN', 'ACCOUNTANT', 'SUPPORT_L2', 'ADMIN'),
    asyncHandler(async (req, res) => {
      const result = await refundService.getMyRefundLimit(req.user.id);
      return res.json(result);
    })
  );

  router.get(
    '/refund-limits',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN', 'ACCOUNTANT'),
    validate(listRefundLimitsQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await refundService.listRefundLimits(req.query);
      return res.json(result);
    })
  );

  router.put(
    '/refund-limits/:staffId',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(staffIdParamSchema, 'params'),
    validate(setRefundLimitSchema, 'body'),
    asyncHandler(async (req, res) => {
      const saved = await refundService.setRefundLimit(
        { staffId: req.params.staffId, ...req.body },
        { user: req.user, requestId: req.id, ip: req.ip }
      );
      return res.json(saved);
    })
  );

  router.post(
    '/refund-limits',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(createRefundLimitSchema, 'body'),
    asyncHandler(async (req, res) => {
      const saved = await refundService.setRefundLimit(req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.status(201).json(saved);
    })
  );

  return router;
}
