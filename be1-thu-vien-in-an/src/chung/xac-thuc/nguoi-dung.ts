import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

/** ACCOUNTANT: kế toán/tài chính (v1.1), xem doanh thu, đối soát, lệnh in; không thao tác nghiệp vụ thư viện */
export type VaiTro = 'LIBRARIAN' | 'ADMIN' | 'SUPPORT_L2' | 'ACCOUNTANT';
export type NhomBanDoc = 'STUDENT' | 'LECTURER' | 'STAFF';

/** Người dùng đã xác thực, gắn vào request bởi AuthGuard. */
export interface AuthUser {
  id: string;
  group: NhomBanDoc;
  role?: VaiTro;
  /** Cơ sở nhân sự được phép thao tác. Quản trị viên: rỗng = tất cả. */
  campusIds: string[];
  /** Danh sách CIDR được phép đăng nhập (nhân sự). Rỗng = không giới hạn. */
  networks: string[];
  /** Nhân sự đã xác thực hai lớp trong phiên này */
  mfa?: boolean;
}

export interface JwtPayload {
  sub: string;
  grp: NhomBanDoc;
  role?: VaiTro;
  cps?: string[];
  nets?: string[];
  /** Nhân sự đã qua bước xác thực hai lớp trong phiên này */
  mfa?: boolean;
  typ: 'access' | 'refresh';
}

export const KIEU_XAC_THUC = 'kieu_xac_thuc';
export const VAI_TRO = 'vai_tro';

/** Endpoint không cần đăng nhập. */
export const CongKhai = () => SetMetadata(KIEU_XAC_THUC, 'public');
/** Endpoint dành cho nhân sự đã đăng nhập nhưng CHƯA qua 2FA (thiết lập, xác minh mã). */
export const ChuaCan2FA = () => SetMetadata(KIEU_XAC_THUC, 'pre-mfa');
/** Endpoint nội bộ cho BE 2 gọi (header X-Service-Token). */
export const ChoDichVu = () => SetMetadata(KIEU_XAC_THUC, 'service');
/** Chỉ nhân sự có một trong các vai trò này. ADMIN luôn được phép. */
export const CanVaiTro = (...roles: VaiTro[]) => SetMetadata(VAI_TRO, roles);

export const NguoiDung = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

/** Nhân sự có được thao tác trên cơ sở này không (quản trị: mọi cơ sở). */
export function coQuyenCoSo(u: AuthUser, campusId: string): boolean {
  if (u.role === 'ADMIN' || u.role === 'SUPPORT_L2' || u.role === 'ACCOUNTANT') return true;
  return !!u.role && u.campusIds.includes(campusId);
}

/** Kiểm tra IPv4 có nằm trong CIDR không. IPv6 / sai định dạng → false. */
export function ipTrongCidr(ip: string, cidr: string): boolean {
  const clean = ip.replace(/^::ffff:/, '');
  const [base, bitsStr] = cidr.split('/');
  const bits = bitsStr === undefined ? 32 : parseInt(bitsStr, 10);
  const toInt = (s: string) => {
    const p = s.split('.').map(Number);
    if (p.length !== 4 || p.some((x) => isNaN(x) || x < 0 || x > 255)) return null;
    return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
  };
  const a = toInt(clean);
  const b = toInt(base);
  if (a === null || b === null) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) >>> 0 === (b & mask) >>> 0;
}
