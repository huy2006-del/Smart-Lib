import crypto from 'node:crypto';
import { logger } from '../logger.js';

const SAFE_REQ_ID = /^[A-Za-z0-9._-]{1,128}$/;

export function requestIdMiddleware(req, res, next) {
  const incoming = req.get('x-request-id');
  const id = incoming && SAFE_REQ_ID.test(incoming.trim()) ? incoming.trim() : crypto.randomUUID();
  req.id = id;
  res.setHeader('x-request-id', id);

  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    if (req.path === '/health' && res.statusCode < 400) return;
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const logData = {
      requestId: id,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    };
    if (res.statusCode >= 500) {
      logger.error(logData, 'HTTP request failed');
    } else if (res.statusCode >= 400) {
      logger.warn(logData, 'HTTP client error');
    } else {
      logger.info(logData, 'HTTP request completed');
    }
  });

  next();
}
