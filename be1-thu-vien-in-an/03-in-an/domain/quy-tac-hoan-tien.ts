/**
 * Quy tắc hoàn tiền in lỗi (BRD v1.1 mục 8). Hàm thuần, test không cần DB.
 * - Mỗi lệnh hoàn tối đa một lần, số tiền không vượt số đã trừ của lệnh.
 * - Người đề xuất không được là chủ lệnh (thủ thư không tự hoàn cho mình).
 * - Phải đối chiếu log lỗi từ agent: không có sự kiện lỗi và lệnh không in thiếu thì cần quản trị duyệt.
 * - Hạn mức theo bạn đọc trong 30 ngày (số lần, tổng tiền): vượt thì cần quản trị duyệt.
 */
export interface DuLieuHoanTien {
  jobStatus: string;
  jobUserId: string | null;
  amountCaptured: number;
  daHoan: boolean;
  coLogLoi: boolean;
  soTienDeNghi: number;
  nguoiDeNghi: string;
  nguoiDuyetLaQuanTri: boolean;
  soLanHoan30Ngay: number;
  tongHoan30Ngay: number;
  hanMucSoLan: number;
  hanMucSoTien: number;
}

export type LyDoTuChoi =
  | 'JOB_NOT_FINISHED'
  | 'REFUND_ALREADY_DONE'
  | 'REFUND_EXCEEDS_JOB'
  | 'SELF_REFUND'
  | 'NEEDS_ADMIN_NO_ERROR_LOG'
  | 'NEEDS_ADMIN_READER_LIMIT';

export function kiemTraHoanTien(d: DuLieuHoanTien): { ok: boolean; reasons: LyDoTuChoi[]; can_admin: boolean } {
  const reasons: LyDoTuChoi[] = [];
  if (!['COMPLETED', 'PARTIAL'].includes(d.jobStatus)) reasons.push('JOB_NOT_FINISHED');
  if (d.daHoan) reasons.push('REFUND_ALREADY_DONE');
  if (d.soTienDeNghi > d.amountCaptured) reasons.push('REFUND_EXCEEDS_JOB');
  if (d.jobUserId && d.nguoiDeNghi === d.jobUserId) reasons.push('SELF_REFUND');
  const vuotHanMuc = d.soLanHoan30Ngay + 1 > d.hanMucSoLan || d.tongHoan30Ngay + d.soTienDeNghi > d.hanMucSoTien;
  const canAdmin = !d.coLogLoi || vuotHanMuc;
  if (!d.nguoiDuyetLaQuanTri) {
    if (!d.coLogLoi) reasons.push('NEEDS_ADMIN_NO_ERROR_LOG');
    if (vuotHanMuc) reasons.push('NEEDS_ADMIN_READER_LIMIT');
  }
  return { ok: reasons.length === 0, reasons, can_admin: canAdmin };
}

export const THONG_DIEP_HOAN_TIEN: Record<LyDoTuChoi, string> = {
  JOB_NOT_FINISHED: 'Lệnh chưa in xong, chưa hoàn được',
  REFUND_ALREADY_DONE: 'Lệnh này đã được hoàn tiền, mỗi lệnh chỉ hoàn một lần',
  REFUND_EXCEEDS_JOB: 'Số tiền hoàn vượt số tiền đã trừ của lệnh',
  SELF_REFUND: 'Không được tự hoàn tiền cho chính mình',
  NEEDS_ADMIN_NO_ERROR_LOG: 'Không có log lỗi từ máy in cho lệnh này, cần quản trị duyệt',
  NEEDS_ADMIN_READER_LIMIT: 'Bạn đọc đã vượt hạn mức hoàn tiền 30 ngày, cần quản trị duyệt',
};
