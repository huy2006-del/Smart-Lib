import { Router } from 'express';
import { asyncHandler } from '../../core/errors.js';
import { validate } from '../../core/middleware/validate.js';
import {
  acknowledgeAlertSchema,
  alertIdParamSchema,
  evaluateAlertsSchema,
  listAlertsQuerySchema,
  resolveAlertSchema,
  retryFailedApprovalsSchema,
} from '../domain/alertW2Schemas.js';

/**
 * [TV1 Tuần 2] Tuyến UC-48 (security_alert lifecycle) & SQ-07 (batch retry approval execution).
 */
export function createAlertW2Routes({ auth, alertW2Service, sq07CallbackW2 }) {
  const router = Router();

  router.post(
    '/alerts/evaluate',
    auth.requireServiceOrStaff('ADMIN'),
    validate(evaluateAlertsSchema, 'body'),
    asyncHandler(async (req, res) => {
      const result = await alertW2Service.evaluateAlerts(req.body);
      return res.json(result);
    })
  );

  router.get(
    '/alerts',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(listAlertsQuerySchema, 'query'),
    asyncHandler(async (req, res) => {
      const result = await alertW2Service.listAlerts(req.query);
      return res.json(result);
    })
  );

  router.post(
    '/alerts/:id/acknowledge',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(alertIdParamSchema, 'params'),
    validate(acknowledgeAlertSchema, 'body'),
    asyncHandler(async (req, res) => {
      const updated = await alertW2Service.acknowledgeAlert(req.params.id, req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  router.post(
    '/alerts/:id/resolve',
    auth.requireAuth,
    auth.requireStaff,
    auth.requireRoles('ADMIN'),
    validate(alertIdParamSchema, 'params'),
    validate(resolveAlertSchema, 'body'),
    asyncHandler(async (req, res) => {
      const updated = await alertW2Service.resolveAlert(req.params.id, req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(updated);
    })
  );

  router.post(
    '/approvals/retry-failed',
    auth.requireServiceOrStaff('ADMIN'),
    validate(retryFailedApprovalsSchema, 'body'),
    asyncHandler(async (req, res) => {
      const result = await sq07CallbackW2.retryFailedApprovals(req.body, {
        user: req.user,
        requestId: req.id,
        ip: req.ip,
      });
      return res.json(result);
    })
  );

  return router;
}
