import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../core/errors.js';
import { getDb } from '../../core/db.js';
import { validate } from '../../core/middleware/validate.js';
import {
  anonymizeReaderData,
  exportReaderPrivacyData,
  runJob06Retention,
} from '../../core/jobs/job06Anonymize.js';

const userIdParamSchema = z.object({
  userId: z.string().uuid('userId phải là UUID hợp lệ'),
});

const anonymizeBodySchema = z.object({
  actorId: z.string().max(255).nullable().optional(),
  reason: z.string().trim().max(500).default('UC-49 approved deletion'),
});

/** [TV1] Tuyến tuân thủ dữ liệu cá nhân (UC-22, UC-49, JOB-06). */
export function createAdminOpsRoutes({ auth, config }) {
  const router = Router();

  router.get(
    '/internal/users/:userId/privacy-export',
    auth.requireServiceToken,
    validate(userIdParamSchema, 'params'),
    asyncHandler(async (req, res) => {
      const data = await exportReaderPrivacyData(req.params.userId, getDb());
      return res.json(data);
    })
  );

  router.post(
    '/internal/users/:userId/anonymize',
    auth.requireServiceToken,
    validate(userIdParamSchema, 'params'),
    validate(anonymizeBodySchema, 'body'),
    asyncHandler(async (req, res) => {
      const summary = await anonymizeReaderData(req.params.userId, {
        config,
        actorId: req.body.actorId || null,
        reason: req.body.reason,
        requestId: req.id,
      });
      return res.json(summary);
    })
  );

  router.post(
    '/internal/jobs/retention/run',
    auth.requireServiceOrStaff('ADMIN'),
    asyncHandler(async (req, res) => {
      const summary = await runJob06Retention({ config, requestId: req.id });
      return res.json({ job: 'JOB-06', summary });
    })
  );

  return router;
}
