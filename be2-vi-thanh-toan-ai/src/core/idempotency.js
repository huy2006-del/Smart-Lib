import crypto from 'node:crypto';
import { AppError } from './errors.js';

export function readIdempotencyKey(req, required = true) {
  const raw = req.get('idempotency-key');
  const key = raw ? String(raw).trim() : '';
  if (!key) {
    if (required) {
      throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Thiếu header Idempotency-Key bắt buộc');
    }
    return null;
  }
  if (key.length > 255) {
    throw new AppError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key tối đa 255 ký tự');
  }
  return key;
}

export function hashPayload(payload) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload ?? {}))
    .digest('hex');
}

export async function checkIdempotency(client, { scope, key, payload }) {
  const reqHash = hashPayload(payload);
  const res = await client.query(
    `SELECT request_hash, status_code, response_body
     FROM idempotency_record
     WHERE scope = $1 AND idem_key = $2`,
    [scope, key]
  );
  if (res.rowCount === 0) {
    return { hit: false, requestHash: reqHash };
  }
  const row = res.rows[0];
  if (row.request_hash !== reqHash) {
    throw new AppError(
      409,
      'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
      'Idempotency-Key đã được sử dụng với dữ liệu yêu cầu khác'
    );
  }
  return { hit: true, statusCode: row.status_code, body: row.response_body };
}

export async function saveIdempotency(client, { scope, key, requestHash, statusCode, body }) {
  await client.query(
    `INSERT INTO idempotency_record (scope, idem_key, request_hash, status_code, response_body)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (scope, idem_key) DO NOTHING`,
    [scope, key, requestHash, statusCode, JSON.stringify(body ?? {})]
  );
}
