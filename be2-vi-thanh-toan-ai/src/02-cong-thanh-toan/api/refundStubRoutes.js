import { Router } from 'express';
import { notImplementedHandler } from '../../core/errors.js';

/** [TV3] Tuyến hoàn tiền (khớp BE 1 http.py: POST /payments/:paymentRef/refunds, SQ-07). */
export function createRefundRoutes({ auth }) {
  const router = Router();
  router.post(
    '/payments/:paymentRef/refunds',
    auth.requireServiceToken,
    notImplementedHandler('TV3', 'POST /payments/:paymentRef/refunds -> { refundRef } (BR-07, BR-08, SQ-07).')
  );
  return router;
}
