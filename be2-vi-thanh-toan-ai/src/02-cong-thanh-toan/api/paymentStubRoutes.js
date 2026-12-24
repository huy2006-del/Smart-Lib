import { Router } from 'express';
import { notImplementedHandler } from '../../core/errors.js';

/** [TV2] Tuyến thanh toán MoMo/VietQR (khớp BE 1 http.py: POST /payments). */
export function createPaymentRoutes({ auth }) {
  const router = Router();
  router.post(
    '/payments',
    auth.requireServiceToken,
    notImplementedHandler('TV2', 'POST /payments -> { paymentRef, payUrl, qrContent, expiresAt } (UC-13, UC-17, SQ-05).')
  );
  return router;
}
