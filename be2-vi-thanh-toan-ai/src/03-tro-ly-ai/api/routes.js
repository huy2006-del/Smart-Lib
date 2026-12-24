import { Router } from 'express';
import { notImplementedHandler } from '../../core/errors.js';

/** [TV5] Phân hệ Trợ lý AI nội bộ (UC-20, UC-21, UC-46, SQ-10 — P2). */
export function createModule03Router({ auth }) {
  const router = Router();
  router.post(
    '/assistant/messages',
    auth.requireAuth,
    notImplementedHandler('TV5', 'Trợ lý AI RAG nội bộ (P2 / giai đoạn 1b, gọi BE 1 bằng JWT của người hỏi).')
  );
  return router;
}
