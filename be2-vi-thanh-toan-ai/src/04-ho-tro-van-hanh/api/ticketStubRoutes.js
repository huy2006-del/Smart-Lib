import { Router } from 'express';
import { notImplementedHandler } from '../../core/errors.js';

/** [TV5] Tuyến phiếu hỗ trợ tầng 1–2 (UC-19, UC-35, UC-36, UC-60). */
export function createTicketRoutes({ auth }) {
  const router = Router();
  router.post(
    '/support-tickets',
    auth.requireAuth,
    notImplementedHandler('TV5', 'Tạo phiếu báo sự cố gắn mã lệnh/giao dịch (UC-19).')
  );
  return router;
}
