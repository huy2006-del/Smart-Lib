import { Router } from 'express';
import { createApprovalRoutes } from './approvalRoutes.js';
import { createAuditRoutes } from './auditRoutes.js';
import { createAdminOpsRoutes } from './adminOpsRoutes.js';
import { createPrinterRoutes } from './printerStubRoutes.js';
import { createTicketRoutes } from './ticketStubRoutes.js';

export function createModule04Router(deps) {
  const router = Router();
  router.use(createAuditRoutes(deps));
  router.use(createApprovalRoutes(deps));
  router.use(createAdminOpsRoutes(deps));
  router.use(createPrinterRoutes(deps));
  router.use(createTicketRoutes(deps));
  return router;
}
