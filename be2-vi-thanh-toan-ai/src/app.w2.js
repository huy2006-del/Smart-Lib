import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';

import { withTransaction } from './core/db.js';
import { createBe1Client } from './core/be1Client.js';
import { createAuthMiddleware } from './core/middleware/auth.js';
import { requestIdMiddleware } from './core/middleware/requestId.js';
import { errorHandler, notFoundHandler } from './core/middleware/errorHandler.js';
import { createApp } from './app.js';

import { auditRepo } from './04-ho-tro-van-hanh/data/auditRepo.js';
import { approvalRepo } from './04-ho-tro-van-hanh/data/approvalRepo.js';
import { alertW2Repo } from './04-ho-tro-van-hanh/data/alertW2Repo.js';
import { createAuditService } from './04-ho-tro-van-hanh/domain/auditService.js';
import { createApprovalService } from './04-ho-tro-van-hanh/domain/approvalService.js';
import { createAlertW2Service } from './04-ho-tro-van-hanh/domain/alertW2Service.js';
import { createSq07CallbackW2 } from './04-ho-tro-van-hanh/domain/sq07CallbackW2.js';
import { createAlertW2Routes } from './04-ho-tro-van-hanh/api/alertW2Routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const openApiW2Path = path.resolve(__dirname, '../openapi/openapi.w2.json');

function loadOpenApiW2Spec() {
  if (!fs.existsSync(openApiW2Path)) return null;
  return JSON.parse(fs.readFileSync(openApiW2Path, 'utf8'));
}

/**
 * Entrypoint Tuần 2 (`createAppW2`):
 *  - Giữ nguyên 100% `src/app.js`, `src/server.js`, `src/04-ho-tro-van-hanh/api/routes.js`.
 *  - Gắn outer router có phạm vi chỉ cho `/alerts*`, `POST /approvals/retry-failed`, `/openapi.w2.json`
 *    với đầy đủ `helmet`, `cors`, `requestIdMiddleware`, `express.json`, `errorHandler`
 *    trước khi ủy quyền phần còn lại sang `createApp(config, sharedOverrides)` để không chạy middleware 2 lần.
 */
export function createAppW2(config, overrides = {}) {
  const w2App = express();
  w2App.disable('x-powered-by');
  w2App.set('trust proxy', 1);

  const auth =
    overrides.auth ||
    createAuthMiddleware({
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

  const runInTx = overrides.runInTx || withTransaction;

  const auditService =
    overrides.auditService ||
    createAuditService({ auditRepo: overrides.auditRepo || auditRepo, config });

  const approvalService =
    overrides.approvalService ||
    createApprovalService({
      approvalRepo: overrides.approvalRepo || approvalRepo,
      auditService,
      be1Client,
      runInTx,
    });

  const effectiveAlertRepo = overrides.alertW2Repo || alertW2Repo;

  const alertW2Service =
    overrides.alertW2Service ||
    createAlertW2Service({
      alertW2Repo: effectiveAlertRepo,
      auditService,
      config,
      runInTx,
    });

  const sq07CallbackW2 =
    overrides.sq07CallbackW2 ||
    createSq07CallbackW2({
      alertW2Repo: effectiveAlertRepo,
      approvalService,
    });

  const sharedOverrides = {
    ...overrides,
    be1Client,
    auditService,
    approvalService,
    runInTx,
  };

  const baseApp = createApp(config, sharedOverrides);

  const w2ScopeRouter = express.Router();
  w2ScopeRouter.use(helmet());
  w2ScopeRouter.use(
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
  w2ScopeRouter.use(requestIdMiddleware);
  w2ScopeRouter.use(express.json({ limit: '2mb' }));

  const openApiW2Spec = loadOpenApiW2Spec();
  if (openApiW2Spec) {
    w2ScopeRouter.get('/openapi.w2.json', (_req, res) => res.json(openApiW2Spec));
  }

  w2ScopeRouter.use(
    createAlertW2Routes({
      config,
      auth,
      alertW2Service,
      sq07CallbackW2,
    })
  );
  w2ScopeRouter.use(notFoundHandler);
  w2ScopeRouter.use(errorHandler);

  const isW2ScopedRequest = (req) =>
    req.path === '/alerts' ||
    req.path.startsWith('/alerts/') ||
    (req.path === '/approvals/retry-failed' && (req.method === 'POST' || req.method === 'OPTIONS')) ||
    (openApiW2Spec !== null && req.path === '/openapi.w2.json');

  w2App.use((req, res, next) => {
    if (isW2ScopedRequest(req)) {
      return w2ScopeRouter(req, res, next);
    }
    return next();
  });

  w2App.use(baseApp);

  return w2App;
}
