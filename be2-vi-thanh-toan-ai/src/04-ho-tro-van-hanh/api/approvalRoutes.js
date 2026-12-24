import { Router } from 'express';
import { asyncHandler } from '../../core/errors.js';
import { validate } from '../../core/middleware/validate.js';
import {
  approvalIdParamSchema,
  cancelApprovalSchema,
  createApprovalSchema,
  decideApprovalSchema,
  listApprovalsQuerySchema,
} from '../domain/approvalSchemas.js';

/**
 * [TV1] UC-34 & UC-43 — Module phê duyệt chung (SQ-07).
 */
export function createApprovalRoutes({ auth, approvalService }) {
  const router = Router();

  router.post(
    '/approvals',
    auth.requireServiceOrStaff('LIBRARIAN', 'ADMIN', 'ACCOUNTANT'),
    validate(createApprovalSchema, 'body'),
    asyncHandler(async (req, res) => {
      const created = await approvalService.createProposal(req.body, {
        user: req.user,
        isInternalService: Boolean(req.isInternalService),
        requestId: req.id,
        ip: req.ip,
      });
      return res.status(201).json(created);
    })
  );

  router.get(
    '/approvals',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('LIBRARIAN', 'ADMIN', 'ACCOUNTANT'),
    validate(listApprovalsQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await approvalService.listProposals(req.query, { user: req.user });
      return res.json(result);
    })
  );

  router.get(
    '/approvals/:id',
    auth.requireServiceOrStaff('LIBRARIAN', 'ADMIN', 'ACCOUNTANT'),
    validate(approvalIdParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const item = await approvalService.getProposal(req.params.id, {
        user: req.user,
        isInternalService: Boolean(req.isInternalService),
      });
      return res.json(item);
    })
  );

  router.post(
    '/approvals/:id/decision',
    auth.requireServiceOrStaff('ADMIN', 'ACCOUNTANT'),
    validate(approvalIdParamSchema, 'params'),
    validate(decideApprovalSchema, 'body'),
    asyncHandler(async (req, res) => {
      const updated = await approvalService.decideProposal(req.params.id, req.body, {
        user: req.user,
        isInternalService: Boolean(req.isInternalService),
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  router.post(
    '/approvals/:id/retry-execution',
    auth.requireServiceOrStaff('ADMIN'),
    validate(approvalIdParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const updated = await approvalService.retryExecution(req.params.id, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  router.post(
    '/approvals/:id/cancel',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('LIBRARIAN', 'ADMIN', 'ACCOUNTANT'),
    validate(approvalIdParamSchema, 'params'),
    validate(cancelApprovalSchema, 'body'),
    asyncHandler(async (req, res) => {
      const updated = await approvalService.cancelProposal(req.params.id, req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  return router;
}
