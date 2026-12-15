import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata, UseInterceptors, applyDecorators } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { Observable, from, lastValueFrom } from 'rxjs';
import { Db } from './db';
import { AppError, xungDot } from './loi';

/**
 * Chống gửi trùng bằng header Idempotency-Key (BRD 6, 15; SQ-02, SQ-03).
 * Gửi lại cùng key trả về đúng kết quả lần đầu, không tạo bản ghi thứ hai.
 * Nếu lần đầu lỗi thì xóa key để client thử lại được.
 */
@Injectable()
export class ChongTrungInterceptor implements NestInterceptor {
  constructor(private readonly db: Db) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return from(this.handle(ctx, next));
  }

  private async handle(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest();
    const res = ctx.switchToHttp().getResponse();
    const key: string | undefined = req.headers['idempotency-key'];
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Thiếu header Idempotency-Key (tối đa 100 ký tự)');
    const owner: string = req.user?.id ?? (req.agent ? `agent:${req.agent.id}` : 'anon');
    const route = `${req.method} ${req.route?.path ?? req.path}`;

    const inserted = await this.db.exec(
      `INSERT INTO idempotency_record (user_id, idem_key, route) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [owner, key, route],
    );
    if (!inserted) {
      const rec = await this.db.one('SELECT * FROM idempotency_record WHERE user_id = $1 AND idem_key = $2', [owner, key]);
      if (!rec) throw xungDot('IDEMPOTENCY_RETRY', 'Vui lòng thử lại');
      if (rec.route !== route) throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã dùng cho thao tác khác');
      if (rec.status === 'IN_PROGRESS') throw xungDot('REQUEST_IN_PROGRESS', 'Yêu cầu trước đang được xử lý');
      res.status(rec.response_status);
      res.setHeader('Idempotent-Replayed', 'true');
      return rec.response_body;
    }

    try {
      const body = await lastValueFrom(next.handle(), { defaultValue: null });
      await this.db.exec(
        `UPDATE idempotency_record SET status = 'DONE', response_status = $3, response_body = $4 WHERE user_id = $1 AND idem_key = $2`,
        [owner, key, res.statusCode, JSON.stringify(body ?? null)],
      );
      return body;
    } catch (e) {
      await this.db.exec('DELETE FROM idempotency_record WHERE user_id = $1 AND idem_key = $2', [owner, key]);
      throw e;
    }
  }
}

export const ChongTrung = () =>
  applyDecorators(
    SetMetadata('chong_trung', true),
    ApiHeader({ name: 'Idempotency-Key', required: true, description: 'UUID do client sinh, gửi lại khi thử lại' }),
    UseInterceptors(ChongTrungInterceptor),
  );
