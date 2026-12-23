import { Router } from 'express';
import { notImplementedHandler } from '../../core/errors.js';

/** [TV2] Tuyến bảng giá & báo giá (khớp BE 1 http.py: POST /prices/quote). */
export function createPriceRoutes({ auth }) {
  const router = Router();
  router.post(
    '/prices/quote',
    auth.requireServiceToken,
    notImplementedHandler('TV2', 'POST /prices/quote -> { priceSnapshotId, unitPrice, total } (UC-12, SQ-03).')
  );
  return router;
}
