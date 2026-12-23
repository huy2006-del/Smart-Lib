import { Router } from 'express';
import { notImplementedHandler } from '../../core/errors.js';

/** [TV4] Tuyến máy in & Agent (khớp BE 1 http.py & client.py MayIn). */
export function createPrinterRoutes({ auth }) {
  const router = Router();
  router.get(
    '/printers/by-qr/:qr',
    auth.requireServiceToken,
    notImplementedHandler('TV4', 'GET /printers/by-qr/:qr -> { printerId, campusId, name, status, supportsColor, supportsA3 }.')
  );
  router.post(
    '/printers/:printerId/jobs',
    auth.requireServiceToken,
    notImplementedHandler('TV4', 'POST /printers/:printerId/jobs -> { dispatchRef } (UC-14, SQ-04).')
  );
  return router;
}
