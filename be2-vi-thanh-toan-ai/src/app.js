import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';

import { checkDbHealth, withTransaction } from './core/db.js';
import { createBe1Client } from './core/be1Client.js';
import { createAuthMiddleware } from './core/middleware/auth.js';
import { requestIdMiddleware } from './core/middleware/requestId.js';
import { errorHandler, notFoundHandler } from './core/middleware/errorHandler.js';
import { listRegisteredApprovalActions } from './core/approvals/handlerRegistry.js';

import { createModule01Router } from './01-bang-gia-vi-so-cai/api/routes.js';
import { createModule02Router } from './02-cong-thanh-toan/api/routes.js';
import { createModule03Router } from './03-tro-ly-ai/api/routes.js';
import { createModule04Router } from './04-ho-tro-van-hanh/api/routes.js';

import { auditRepo } from './04-ho-tro-van-hanh/data/auditRepo.js';
import { approvalRepo } from './04-ho-tro-van-hanh/data/approvalRepo.js';
import { createAuditService } from './04-ho-tro-van-hanh/domain/auditService.js';
import { createApprovalService } from './04-ho-tro-van-hanh/domain/approvalService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const openApiPath = path.resolve(__dirname, '../openapi/openapi.json');

function loadOpenApiSpec() {
  return JSON.parse(fs.readFileSync(openApiPath, 'utf8'));
}

export function createApp(config, overrides = {}) {
  const app = express();
  const openApiSpec = loadOpenApiSpec();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.corsOriginsList.includes('*') || config.corsOriginsList.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      exposedHeaders: ['Idempotent-Replayed', 'X-Request-Id'],
    })
  );
  app.use(requestIdMiddleware);
  app.use(express.json({ limit: '2mb' }));

  const auth = createAuthMiddleware({
    jwtSecret: config.JWT_SECRET,
    serviceToken: config.SERVICE_TOKEN,
    staffMfaRequired: config.STAFF_MFA_REQUIRED,
    staffRefreshTokenTtlHours: config.STAFF_REFRESH_TOKEN_TTL,
    trustedProxies: config.trustedProxiesList,
  });

  const be1Client =
    overrides.be1Client ||
    createBe1Client({
      baseUrl: config.BE1_BASE_URL,
      serviceToken: config.SERVICE_TOKEN,
      timeoutMs: config.BE1_TIMEOUT_MS,
    });

  const auditService =
    overrides.auditService || createAuditService({ auditRepo: overrides.auditRepo || auditRepo, config });

  const approvalService =
    overrides.approvalService ||
    createApprovalService({
      approvalRepo: overrides.approvalRepo || approvalRepo,
      auditService,
      be1Client,
      runInTx: overrides.runInTx || withTransaction,
    });

  const deps = { config, auth, be1Client, auditService, approvalService };

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'smart-lib-be2',
      paymentMode: config.PAYMENT_MODE,
      registeredApprovalActions: listRegisteredApprovalActions(),
    });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      const dbHealth = overrides.dbHealth ? await overrides.dbHealth() : await checkDbHealth();
      return res.json({ status: 'ready', db: dbHealth });
    } catch (err) {
      return res.status(503).json({
        code: 'DB_UNAVAILABLE',
        message: 'PostgreSQL BE 2 chưa sẵn sàng',
        details: err.message,
      });
    }
  });

  app.get('/openapi.json', (_req, res) => res.json(openApiSpec));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use(createModule01Router(deps));
  app.use(createModule02Router(deps));
  app.use(createModule03Router(deps));
  app.use(createModule04Router(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
