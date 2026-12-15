import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Response } from 'express';

/**
 * Lỗi nghiệp vụ. `code` là mã máy đọc được để FE hiển thị đúng thông báo,
 * `message` là câu tiếng Việt cho người dùng.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const khongTimThay = (what: string) => new AppError(404, 'NOT_FOUND', `Không tìm thấy ${what}`);
export const khongCoQuyen = (msg = 'Bạn không có quyền thực hiện thao tác này') => new AppError(403, 'FORBIDDEN', msg);
export const xungDot = (code: string, msg: string, details?: Record<string, unknown>) => new AppError(409, code, msg, details);
export const khongHopLe = (code: string, msg: string, details?: Record<string, unknown>) => new AppError(422, code, msg, details);

@Catch()
export class AppErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Loi');

  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (err instanceof AppError) {
      res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
      return;
    }
    if (err instanceof HttpException) {
      const body = err.getResponse();
      const message = typeof body === 'string' ? body : (body as any).message;
      res.status(err.getStatus()).json({ code: httpCode(err.getStatus()), message, details: typeof body === 'object' ? body : undefined });
      return;
    }
    // Lỗi DB do ràng buộc duy nhất / loại trừ → 409 thay vì 500
    const pg = err as { code?: string; constraint?: string };
    if (pg && (pg.code === '23505' || pg.code === '23P01')) {
      res.status(409).json({ code: 'CONFLICT', message: 'Dữ liệu bị trùng hoặc xung đột', details: { constraint: pg.constraint } });
      return;
    }
    this.log.error(err instanceof Error ? err.stack : String(err));
    res.status(500).json({ code: 'INTERNAL', message: 'Lỗi hệ thống, vui lòng thử lại sau' });
  }
}

function httpCode(status: number) {
  return ({ 400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' } as Record<number, string>)[status] ?? 'ERROR';
}
