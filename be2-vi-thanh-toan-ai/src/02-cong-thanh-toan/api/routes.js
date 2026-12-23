import { Router } from 'express';
import { createPaymentRoutes } from './paymentStubRoutes.js';
import { createRefundRoutes } from './refundStubRoutes.js';

export function createModule02Router(deps) {
  const router = Router();
  router.use(createPaymentRoutes(deps));
  router.use(createRefundRoutes(deps));
  return router;
}
