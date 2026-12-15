/**
 * Quy tắc mượn/trả thuần (không đụng DB) để test dễ. Số liệu lấy từ loan_policy,
 * mặc định theo BRD 4.3, cấu hình được trên web quản trị (UC-41).
 */
import { congNgay, soNgay } from '../../src/chung/thoi-gian';

export interface ChinhSach {
  id: string;
  max_items: number;
  loan_days: number;
  max_renewals: number;
  renew_days: number;
  fine_per_day: number;
}

export type LyDoTuChoi =
  | 'ACCOUNT_INACTIVE'
  | 'NO_POLICY'
  | 'IN_LIBRARY_USE_ONLY'
  | 'MAX_ITEMS_REACHED'
  | 'HAS_OVERDUE'
  | 'HAS_UNPAID_FINES'
  | 'COPY_NOT_AVAILABLE'
  | 'WRONG_CAMPUS'
  | 'RESERVED_FOR_OTHER';

export const THONG_DIEP: Record<LyDoTuChoi, string> = {
  ACCOUNT_INACTIVE: 'Tài khoản đang bị khóa hoặc đã tốt nghiệp',
  NO_POLICY: 'Chưa có chính sách mượn cho nhóm bạn đọc và loại tài liệu này',
  IN_LIBRARY_USE_ONLY: 'Tài liệu chỉ đọc tại chỗ, không mượn về',
  MAX_ITEMS_REACHED: 'Bạn đã mượn đủ số cuốn tối đa',
  HAS_OVERDUE: 'Bạn còn sách quá hạn, cần trả trước khi mượn mới',
  HAS_UNPAID_FINES: 'Bạn còn tiền phạt chưa trả',
  COPY_NOT_AVAILABLE: 'Cuốn sách này đang không sẵn sàng để mượn',
  WRONG_CAMPUS: 'Cuốn sách không thuộc cơ sở bạn đang đứng',
  RESERVED_FOR_OTHER: 'Cuốn sách đang được giữ cho người đặt trước',
};

export interface DuKienMuon {
  userStatus: string;
  policy: ChinhSach | null;
  openLoans: number;
  overdueLoans: number;
  unpaidFines: number;
  blockOnUnpaidFines: boolean;
  copyStatus: string;
  copyCampusId: string;
  campusId: string;
  /** Bản sách đang ON_HOLD: người được giữ (null nếu không giữ) */
  heldForUserId: string | null;
  userId: string;
}

/** Trả về danh sách lý do từ chối; rỗng = được mượn. */
export function kiemTraMuon(d: DuKienMuon): LyDoTuChoi[] {
  const r: LyDoTuChoi[] = [];
  if (d.userStatus !== 'ACTIVE') r.push('ACCOUNT_INACTIVE');
  if (!d.policy) r.push('NO_POLICY');
  else if (d.policy.max_items <= 0 || d.policy.loan_days <= 0) r.push('IN_LIBRARY_USE_ONLY');
  else if (d.openLoans >= d.policy.max_items) r.push('MAX_ITEMS_REACHED');
  if (d.overdueLoans > 0) r.push('HAS_OVERDUE');
  if (d.blockOnUnpaidFines && d.unpaidFines > 0) r.push('HAS_UNPAID_FINES');
  if (d.copyCampusId !== d.campusId) r.push('WRONG_CAMPUS');
  if (d.copyStatus === 'ON_HOLD') {
    if (d.heldForUserId !== d.userId) r.push('RESERVED_FOR_OTHER');
  } else if (d.copyStatus !== 'AVAILABLE') r.push('COPY_NOT_AVAILABLE');
  return r;
}

export function hanTra(ngayMuon: string, policy: ChinhSach): string {
  return congNgay(ngayMuon, policy.loan_days);
}

export type LyDoKhongGiaHan = 'OVERDUE' | 'MAX_RENEWALS' | 'HAS_RESERVATION' | 'ALREADY_RETURNED';

/** BRD 4.3: không cho gia hạn khi có người đặt trước hoặc đã quá hạn. */
export function kiemTraGiaHan(d: {
  homNay: string;
  hanTra: string;
  daTra: boolean;
  soLanGiaHan: number;
  policy: ChinhSach;
  coNguoiDatTruoc: boolean;
}): LyDoKhongGiaHan | null {
  if (d.daTra) return 'ALREADY_RETURNED';
  if (d.homNay > d.hanTra) return 'OVERDUE';
  if (d.soLanGiaHan >= d.policy.max_renewals) return 'MAX_RENEWALS';
  if (d.coNguoiDatTruoc) return 'HAS_RESERVATION';
  return null;
}

/** Gia hạn tính từ hạn trả hiện tại. */
export function hanMoiKhiGiaHan(hanCu: string, policy: ChinhSach): string {
  return congNgay(hanCu, policy.renew_days);
}

/** Phạt trễ hạn = số ngày trễ × mức phạt/ngày (1.000đ/cuốn/ngày mặc định). */
export function tinhPhatTre(hanTra: string, ngayTinh: string, phatMoiNgay: number): { soNgayTre: number; soTien: number } {
  const n = Math.max(0, soNgay(hanTra, ngayTinh));
  return { soNgayTre: n, soTien: n * phatMoiNgay };
}
