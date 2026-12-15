import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { AppError } from '../../src/chung/loi';
import { JwtPayload } from '../../src/chung/xac-thuc/nguoi-dung';
import { AppUserRow, NguoiDungRepo } from '../data/nguoi-dung.repo';
import { DANH_BA_GOOGLE, DanhBaGoogle, XAC_MINH_GOOGLE, XacMinhGoogle } from './google';

const MOT_NGAY_MS = 24 * 3600 * 1000;

export interface KetQuaDangNhap {
  access_token: string;
  refresh_token: string;
  expires_in: string;
  user: AppUserRow;
  role: string | null;
  can_borrow: boolean;
  can_print: boolean;
  consent_required: boolean;
  consent_version: string;
  /** Nhân sự: cần nhập mã 2FA (POST /auth/mfa/verify) trước khi dùng quyền nhân sự */
  mfa_required: boolean;
  mfa_enrolled: boolean | null;
}

/** SQ-01: Đăng nhập Google và cấp phiên. */
@Injectable()
export class XacThucService {
  constructor(
    private readonly repo: NguoiDungRepo,
    private readonly jwt: JwtService,
    @Inject(XAC_MINH_GOOGLE) private readonly google: XacMinhGoogle,
    @Inject(DANH_BA_GOOGLE) private readonly danhBa: DanhBaGoogle,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async dangNhapGoogle(idToken: string): Promise<KetQuaDangNhap> {
    const g = await this.google.xacMinh(idToken);
    let user = (await this.repo.theoGoogleSub(g.sub)) ?? (await this.repo.theoEmail(g.email));
    if (!user) {
      user = await this.repo.tao({ email: g.email, full_name: g.name, google_subject: g.sub });
    } else if (!user.google_subject) {
      user = (await this.repo.capNhat(user.id, { google_subject: g.sub }))!;
    }
    // Lần đầu hoặc dữ liệu cũ hơn 24 giờ thì đồng bộ hồ sơ từ Google Directory
    if (!user.last_synced_at || Date.now() - new Date(user.last_synced_at).getTime() > MOT_NGAY_MS) {
      user = await this.dongBoHoSo(user);
    }
    return this.capPhien(user);
  }

  /** Chỉ dùng khi AUTH_DEV_LOGIN=true, để team FE thử mà không cần Google. */
  async dangNhapDev(email: string, fullName?: string): Promise<KetQuaDangNhap> {
    if (!this.cfg.auth.devLogin) throw new AppError(404, 'NOT_FOUND', 'Không có endpoint này');
    const user = (await this.repo.theoEmail(email)) ?? (await this.repo.tao({ email, full_name: fullName ?? email }));
    return this.capPhien(user);
  }

  async lamMoi(refreshToken: string): Promise<KetQuaDangNhap> {
    let p: JwtPayload;
    try {
      p = await this.jwt.verifyAsync<JwtPayload>(refreshToken);
    } catch {
      throw new AppError(401, 'TOKEN_INVALID', 'Refresh token không hợp lệ');
    }
    if (p.typ !== 'refresh') throw new AppError(401, 'TOKEN_INVALID', 'Sai loại token');
    const user = await this.repo.theoId(p.sub);
    if (!user || user.status === 'ANONYMIZED') throw new AppError(401, 'TOKEN_INVALID', 'Tài khoản không tồn tại');
    // Giữ trạng thái 2FA của phiên (refresh của nhân sự có hạn ngắn STAFF_REFRESH_TOKEN_TTL)
    return this.capPhien(user, !!p.mfa);
  }

  /** Cấp lại phiên có cờ mfa sau khi nhân sự nhập đúng mã 2FA */
  async phienSau2FA(userId: string) {
    const user = await this.repo.theoId(userId);
    if (!user) throw new AppError(401, 'TOKEN_INVALID', 'Tài khoản không tồn tại');
    return this.capPhien(user, true);
  }

  private async dongBoHoSo(user: AppUserRow): Promise<AppUserRow> {
    const hs = await this.danhBa.layHoSo(user.email);
    const f: Partial<AppUserRow> = { last_synced_at: new Date() };
    if (hs) {
      if (hs.fullName) f.full_name = hs.fullName;
      if (hs.group) f.user_group = hs.group;
      if (hs.studentCode) f.student_code = hs.studentCode;
      // Tài khoản bị khóa hoặc tốt nghiệp thì quyền mượn và in bị khóa theo (BRD 4.1)
      f.status = hs.locked ? 'LOCKED' : hs.graduated ? 'GRADUATED' : 'ACTIVE';
      // Mốc tính thời hạn lưu dữ liệu sau khi tốt nghiệp/bị khóa
      if (f.status !== 'ACTIVE' && user.status === 'ACTIVE') f.inactive_since = new Date();
      if (f.status === 'ACTIVE') f.inactive_since = null;
    }
    return (await this.repo.capNhat(user.id, f))!;
  }

  private async capPhien(user: AppUserRow, mfa = false): Promise<KetQuaDangNhap> {
    if (user.status === 'ANONYMIZED') throw new AppError(403, 'ACCOUNT_ANONYMIZED', 'Tài khoản đã được xóa dữ liệu theo yêu cầu');
    const staff = await this.repo.nhanSu(user.id);
    const base: Omit<JwtPayload, 'typ'> = {
      sub: user.id,
      grp: user.user_group,
      role: staff?.role,
      cps: staff?.campus_ids,
      nets: staff?.allowed_networks,
      mfa: staff ? mfa : undefined,
    };
    const access_token = await this.jwt.signAsync({ ...base, typ: 'access' }, { expiresIn: this.cfg.auth.accessTtl as any });
    const refresh_token = await this.jwt.signAsync(
      { sub: user.id, grp: user.user_group, mfa: staff ? mfa : undefined, typ: 'refresh' },
      { expiresIn: (staff ? this.cfg.auth.staffRefreshTtl : this.cfg.auth.refreshTtl) as any },
    );
    const mfaEnrolled = staff ? !!(await this.repo.daBat2FA(user.id)) : null;
    const consent = await this.repo.daDongY(user.id, this.cfg.auth.consentVersion);
    const active = user.status === 'ACTIVE' && !!consent;
    return {
      access_token,
      refresh_token,
      expires_in: this.cfg.auth.accessTtl,
      user,
      role: staff?.role ?? null,
      can_borrow: active,
      can_print: active,
      consent_required: !consent,
      consent_version: this.cfg.auth.consentVersion,
      mfa_required: !!staff && this.cfg.auth.staffMfaRequired && !mfa,
      mfa_enrolled: mfaEnrolled,
    };
  }
}
