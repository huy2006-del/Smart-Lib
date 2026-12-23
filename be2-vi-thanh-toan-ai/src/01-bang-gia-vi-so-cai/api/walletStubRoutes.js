import { Router } from 'express';
import { AppError, notImplementedHandler, sendError } from '../../core/errors.js';

/** [TV3] Tuyến ví nội bộ (ngoài phạm vi pilot PER_JOB — CON-03). */
export function createWalletRoutes({ auth, config }) {
  const router = Router();

  const ensureWalletEnabled = (req, res, next) => {
    if (config.PAYMENT_MODE !== 'WALLET') {
      return sendError(
        res,
        new AppError(403, 'WALLET_DISABLED', 'Ví nội bộ đang tắt ở chế độ pilot (PAYMENT_MODE=PER_JOB)'),
        req.id
      );
    }
    return next();
  };

  router.post('/wallet/holds', auth.requireServiceToken, ensureWalletEnabled, notImplementedHandler('TV3', 'Ví nội bộ ngoài pilot.'));
  router.post('/wallet/holds/:holdRef/capture', auth.requireServiceToken, ensureWalletEnabled, notImplementedHandler('TV3', 'Ví nội bộ ngoài pilot.'));
  router.post('/wallet/holds/:holdRef/release', auth.requireServiceToken, ensureWalletEnabled, notImplementedHandler('TV3', 'Ví nội bộ ngoài pilot.'));
  router.post('/wallet/charges', auth.requireServiceToken, ensureWalletEnabled, notImplementedHandler('TV3', 'Ví nội bộ ngoài pilot.'));

  return router;
}
