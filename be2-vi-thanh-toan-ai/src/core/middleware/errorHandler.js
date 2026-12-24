import { AppError, sendError } from '../errors.js';
import { logger } from '../logger.js';

export function notFoundHandler(req, res) {
  return sendError(
    res,
    new AppError(404, 'ROUTE_NOT_FOUND', `Không tìm thấy đường dẫn ${req.method} ${req.originalUrl}`),
    req.id
  );
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return sendError(res, err, req.id);
  }

  if (err && err.type === 'entity.parse.failed') {
    return sendError(res, new AppError(400, 'INVALID_JSON', 'Nội dung JSON không hợp lệ'), req.id);
  }

  if (err && err.code) {
    if (err.code === '22P02') {
      return sendError(res, new AppError(400, 'INVALID_IDENTIFIER', 'Định dạng mã (UUID) hoặc tham số không hợp lệ'), req.id);
    }
    if (err.code === '23505') {
      return sendError(res, new AppError(409, 'DUPLICATE_RESOURCE', 'Dữ liệu đã tồn tại (vi phạm ràng buộc duy nhất)'), req.id);
    }
    if (err.code === '23503') {
      return sendError(res, new AppError(409, 'FOREIGN_KEY_VIOLATION', 'Tham chiếu dữ liệu không hợp lệ'), req.id);
    }
    if (err.code === '23514') {
      return sendError(res, new AppError(422, 'CHECK_CONSTRAINT_VIOLATION', err.message || 'Vi phạm ràng buộc nghiệp vụ'), req.id);
    }
    if (err.code === '23P01') {
      return sendError(res, new AppError(409, 'RANGE_OVERLAP', 'Khoảng thời gian hiệu lực bị chồng lấn'), req.id);
    }
  }

  logger.error({ err, requestId: req.id, method: req.method, path: req.originalUrl }, 'Lỗi không xác định');
  return sendError(res, new AppError(500, 'INTERNAL_ERROR', 'Đã xảy ra lỗi hệ thống nội bộ'), req.id);
}
