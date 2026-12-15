import { Inject, Injectable } from '@nestjs/common';
import { BE2_CLIENT, Be2Client } from '../../src/chung/be2/be2.client';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongTimThay } from '../../src/chung/loi';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';
import { giaiMa, khoaMaHoa, kiemTraMa, maHoa, otpauthUrl, taoBiMat } from './totp';

/**
 * Xác thực hai lớp bắt buộc cho mọi nhân sự (BRD v1.1 mục 8): thủ thư, kế toán, quản trị, kỹ thuật.
 * Hai tầng: (1) Google Workspace bật 2-Step Verification bắt buộc cho đơn vị tổ chức của nhân sự;
 * (2) BE 1 tự kiểm TOTP để không phụ thuộc cấu hình Workspace (Google ID token không cho biết đã qua 2FA hay chưa).
 */
@Injectable()
export class XacThucHaiLopService {
  private readonly key: Buffer;

  constructor(
    private readonly db: Db,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {
    this.key = khoaMaHoa(cfg.auth.mfaEncKey || `mfa:${cfg.auth.jwtSecret}`);
  }

  async trangThai(userId: string) {
    const r = await this.db.one('SELECT enabled_at FROM staff_mfa WHERE user_id = $1', [userId]);
    return { enrolled: !!r?.enabled_at };
  }

  /** Tạo bí mật mới (chỉ khi chưa kích hoạt). App quản trị hiện QR từ otpauth_url. */
  async thietLap(u: AuthUser) {
    if (!u.role) throw new AppError(403, 'FORBIDDEN', 'Chỉ tài khoản nhân sự cần 2FA');
    const cur = await this.db.one('SELECT enabled_at FROM staff_mfa WHERE user_id = $1', [u.id]);
    if (cur?.enabled_at) throw new AppError(409, 'MFA_ALREADY_ENROLLED', 'Đã kích hoạt 2FA. Mất điện thoại thì nhờ quản trị đặt lại');
    const user = await this.db.one('SELECT email FROM app_user WHERE id = $1', [u.id]);
    const secret = taoBiMat();
    await this.db.exec(
      `INSERT INTO staff_mfa (user_id, secret_enc) VALUES ($1,$2)
       ON CONFLICT (user_id) DO UPDATE SET secret_enc = EXCLUDED.secret_enc, last_step = 0, created_at = now()`,
      [u.id, maHoa(this.key, secret)],
    );
    return { secret, otpauth_url: otpauthUrl(this.cfg.auth.mfaIssuer, user!.email, secret) };
  }

  /** Kiểm mã 6 số. Lần đầu đúng thì kích hoạt. Trả true nếu đúng. */
  async xacMinh(userId: string, code: string): Promise<boolean> {
    return this.db.tx(async (c) => {
      const r = await this.db.one('SELECT secret_enc, enabled_at, last_step FROM staff_mfa WHERE user_id = $1 FOR UPDATE', [userId], c);
      if (!r) throw new AppError(409, 'MFA_NOT_ENROLLED', 'Chưa thiết lập 2FA, gọi /auth/mfa/setup trước');
      const step = kiemTraMa(giaiMa(this.key, r.secret_enc), code, Number(r.last_step));
      if (step === null) {
        await this.be2.ghiAudit({ actorId: userId, action: 'MFA_FAILED', targetType: 'USER', targetId: userId });
        return false;
      }
      await c.query('UPDATE staff_mfa SET last_step = $2, enabled_at = COALESCE(enabled_at, now()) WHERE user_id = $1', [userId, step]);
      return true;
    });
  }

  /** Quản trị đặt lại 2FA khi nhân sự mất điện thoại */
  async datLai(admin: AuthUser, userId: string, ip?: string) {
    const n = await this.db.exec('DELETE FROM staff_mfa WHERE user_id = $1', [userId]);
    if (!n) throw khongTimThay('thiết lập 2FA');
    await this.be2.ghiAudit({ actorId: admin.id, action: 'MFA_RESET', targetType: 'USER', targetId: userId, ip });
    return { reset: true };
  }
}
