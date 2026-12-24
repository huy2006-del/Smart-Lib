/**
 * Lỗi nghiệp vụ chuẩn hóa khớp hợp đồng BE 1 (be1/app/chung/be2/http.py & loi.py đọc `code`, `message`, `details`).
 */
export class AppError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const isUuid = (value) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export function sendError(res, err, requestId) {
  const status = err.status || 500;
  const body = {
    code: err.code || 'INTERNAL_ERROR',
    message: err.message || 'Lỗi máy chủ nội bộ',
    requestId: requestId || null,
  };
  if (err.details !== undefined) {
    body.details = err.details;
  }
  return res.status(status).json(body);
}

export function notImplementedHandler(ownerLabel, hint) {
  return (req, res) => {
    const err = new AppError(
      501,
      'NOT_IMPLEMENTED',
      `Endpoint ${req.method} ${req.baseUrl}${req.path} chưa được triển khai (${ownerLabel}). ${hint || ''}`.trim()
    );
    return sendError(res, err, req.id);
  };
}
