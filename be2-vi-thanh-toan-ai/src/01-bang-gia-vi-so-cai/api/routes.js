import { Router } from 'express';
import { createPriceRoutes } from './priceStubRoutes.js';
import { createWalletRoutes } from './walletStubRoutes.js';

export function createModule01Router(deps) {
  const router = Router();
  router.use(createPriceRoutes(deps));
  router.use(createWalletRoutes(deps));
  return router;
}
