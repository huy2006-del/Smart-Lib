import { Logger } from '@nestjs/common';
import { JWT, OAuth2Client } from 'google-auth-library';
import { AppError } from '../../src/chung/loi';

export interface DanhTinhGoogle {
  sub: string;
  email: string;
  name: string;
}

/** Xác minh ID token Google: chữ ký, audience (client ID của 3 FE), domain trường (SQ-01). */
export interface XacMinhGoogle {
  xacMinh(idToken: string): Promise<DanhTinhGoogle>;
}
export const XAC_MINH_GOOGLE = Symbol('XAC_MINH_GOOGLE');

export class XacMinhGoogleThat implements XacMinhGoogle {
  private readonly client = new OAuth2Client();
  constructor(
    private readonly clientIds: string[],
    private readonly domain: string,
  ) {}

  async xacMinh(idToken: string): Promise<DanhTinhGoogle> {
    let payload;
    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience: this.clientIds });
      payload = ticket.getPayload();
    } catch {
      throw new AppError(401, 'GOOGLE_TOKEN_INVALID', 'Token Google không hợp lệ');
    }
    if (!payload?.sub || !payload.email || !payload.email_verified) throw new AppError(401, 'GOOGLE_TOKEN_INVALID', 'Token Google thiếu email');
    if (this.domain && payload.hd !== this.domain) {
      throw new AppError(401, 'DOMAIN_NOT_ALLOWED', `Chỉ chấp nhận tài khoản @${this.domain}`);
    }
    return { sub: payload.sub, email: payload.email.toLowerCase(), name: payload.name ?? payload.email };
  }
}

/** Hồ sơ lấy từ Google Directory (thư mục người dùng của Workspace). */
export interface HoSoDanhBa {
  fullName?: string;
  studentCode?: string;
  group?: 'STUDENT' | 'LECTURER' | 'STAFF';
  locked?: boolean;
  graduated?: boolean;
}

export interface DanhBaGoogle {
  layHoSo(email: string): Promise<HoSoDanhBa | null>;
}
export const DANH_BA_GOOGLE = Symbol('DANH_BA_GOOGLE');

/** Dùng khi chưa có quyền Admin SDK: không đồng bộ gì, giữ dữ liệu hiện có. */
export class DanhBaRong implements DanhBaGoogle {
  async layHoSo() {
    return null;
  }
}

/**
 * Đọc Admin SDK Directory bằng service account ủy quyền toàn domain.
 * Quy ước tạm (BRD mục 16 còn mở, cần nhà trường chốt):
 *  - Nhóm theo đơn vị tổ chức: orgUnitPath chứa /SinhVien → STUDENT, /GiangVien → LECTURER, còn lại STAFF.
 *  - Mã số sinh viên lấy từ externalIds type "organization" hoặc employeeId.
 *  - Tốt nghiệp: orgUnitPath chứa /TotNghiep.
 */
export class DanhBaGoogleThat implements DanhBaGoogle {
  private readonly log = new Logger('DanhBaGoogle');
  private readonly jwt: JWT;

  constructor(saJson: string, adminEmail: string) {
    const sa = JSON.parse(saJson);
    this.jwt = new JWT({
      email: sa.client_email,
      key: sa.private_key,
      scopes: ['https://www.googleapis.com/auth/admin.directory.user.readonly'],
      subject: adminEmail,
    });
  }

  async layHoSo(email: string): Promise<HoSoDanhBa | null> {
    try {
      const r = await this.jwt.request<any>({
        url: `https://admin.googleapis.com/admin/directory/v1/users/${encodeURIComponent(email)}?projection=full`,
      });
      const u = r.data;
      const ou: string = u.orgUnitPath ?? '';
      const ext = (u.externalIds ?? []).find((x: any) => x.type === 'organization' || x.type === 'login_id');
      return {
        fullName: u.name?.fullName,
        studentCode: ext?.value ?? u.employeeId,
        group: /sinhvien/i.test(ou) ? 'STUDENT' : /giangvien/i.test(ou) ? 'LECTURER' : 'STAFF',
        locked: !!u.suspended,
        graduated: /totnghiep/i.test(ou),
      };
    } catch (e) {
      this.log.warn(`Không lấy được hồ sơ ${email}: ${(e as Error).message}`);
      return null;
    }
  }
}
