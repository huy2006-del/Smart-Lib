import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { createHash, timingSafeEqual } from 'crypto';
import { APP_CONFIG, AppConfig } from '../config';
import { Db } from '../db';
import { AppError, khongCoQuyen } from '../loi';
import { AuthUser, ipTrongCidr, JwtPayload, KIEU_XAC_THUC, VAI_TRO, VaiTro } from './nguoi-dung';

export function bamSha256(s: string) {
  return createHash('sha256').update(s).digest('hex');
}

function soSanhAnToan(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Guard toàn cục. Mặc định mọi endpoint cần access token của người dùng.
 * Phân quyền xử lý ở BE theo vai trò và cơ sở (BRD mục 3), không dựa vào FE ẩn nút.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly db: Db,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const kieu = this.reflector.getAllAndOverride<string>(KIEU_XAC_THUC, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest();
    if (kieu === 'public') return true;
    if (kieu === 'service') return this.xacThucDichVu(req);
    if (kieu === 'agent') return this.xacThucAgent(req);

    const header: string = req.headers['authorization'] ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Chưa đăng nhập');
    let p: JwtPayload;
    try {
      p = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new AppError(401, 'TOKEN_INVALID', 'Phiên đăng nhập hết hạn hoặc không hợp lệ');
    }
    if (p.typ !== 'access') throw new AppError(401, 'TOKEN_INVALID', 'Sai loại token');
    const user: AuthUser = { id: p.sub, group: p.grp, role: p.role, campusIds: p.cps ?? [], networks: p.nets ?? [] };

    // Hạn chế nơi đăng nhập của nhân sự (mạng nội bộ cơ sở)
    if (user.role && user.networks.length > 0) {
      const ip = req.ip ?? '';
      if (!user.networks.some((n) => ipTrongCidr(ip, n))) throw khongCoQuyen('Tài khoản nhân sự chỉ dùng được trong mạng của cơ sở');
    }

    const roles = this.reflector.getAllAndOverride<VaiTro[]>(VAI_TRO, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length) {
      if (!user.role) throw khongCoQuyen();
      if (user.role !== 'ADMIN' && !roles.includes(user.role)) throw khongCoQuyen();
    }
    req.user = user;
    return true;
  }

  private xacThucDichVu(req: any) {
    const t: string = req.headers['x-service-token'] ?? '';
    if (!t || !soSanhAnToan(t, this.cfg.serviceToken)) throw new AppError(401, 'UNAUTHORIZED', 'Sai token dịch vụ');
    return true;
  }

  private async xacThucAgent(req: any) {
    const header: string = req.headers['authorization'] ?? '';
    const m = /^Agent ([0-9a-f-]{36}):(.+)$/i.exec(header);
    if (!m) throw new AppError(401, 'UNAUTHORIZED', 'Thiếu thông tin xác thực agent');
    const agent = await this.db.one<{ id: string; campus_id: string; secret_hash: string }>(
      'SELECT id, campus_id, secret_hash FROM site_agent WHERE id = $1',
      [m[1]],
    );
    if (!agent || !soSanhAnToan(agent.secret_hash, bamSha256(m[2]))) throw new AppError(401, 'UNAUTHORIZED', 'Agent không hợp lệ');
    req.agent = { id: agent.id, campusId: agent.campus_id };
    return true;
  }
}
