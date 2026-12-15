/**
 * Tính số tờ, chia phần miễn phí / tính tiền, số tiền trừ thật. Thuần, không đụng DB.
 * Quy ước tạm (BRD 16 còn mở): đơn vị tính là TỜ; in 2 mặt thì 1 tờ = 2 trang.
 */

/** Đếm số trang được chọn từ khoảng trang dạng "1-3,5,8-10". Rỗng = tất cả. */
export function demTrangChon(pageRange: string | undefined | null, pageCount: number): number {
  if (!pageRange || !pageRange.trim()) return pageCount;
  const chosen = new Set<number>();
  for (const part of pageRange.split(',')) {
    const p = part.trim();
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(p);
    if (!m) throw new Error(`Khoảng trang không hợp lệ: "${p}"`);
    const a = parseInt(m[1], 10);
    const b = m[2] ? parseInt(m[2], 10) : a;
    if (a < 1 || b < a || b > pageCount) throw new Error(`Khoảng trang "${p}" vượt quá ${pageCount} trang`);
    for (let i = a; i <= b; i++) chosen.add(i);
  }
  return chosen.size;
}

export function tinhSoTo(soTrang: number, soBan: number, haiMat: boolean): number {
  return Math.ceil(soTrang / (haiMat ? 2 : 1)) * soBan;
}

/**
 * Chia lệnh ở ranh giới miễn phí (BRD 5.2): dùng hết tờ miễn phí còn lại trước, phần dư tính tiền.
 * duocMienPhi = false khi nhóm/khổ/màu không thuộc ưu đãi.
 */
export function chiaMienPhi(tongTo: number, conMienPhi: number, duocMienPhi: boolean) {
  const free = duocMienPhi ? Math.max(0, Math.min(tongTo, conMienPhi)) : 0;
  return { free, paid: tongTo - free };
}

/**
 * Trừ thật theo số tờ máy đã in (BRD 5.3). Tờ miễn phí được dùng trước.
 * Số tiền không vượt số đã giữ.
 */
export function tinhTienTru(daIn: number, mienPhiDaGiu: number, donGia: number, tienDaGiu: number) {
  const freeUsed = Math.min(mienPhiDaGiu, daIn);
  const paidPrinted = daIn - freeUsed;
  return { freeUsed, paidPrinted, amount: Math.min(paidPrinted * donGia, tienDaGiu) };
}

export type TrangThaiLenh =
  | 'PENDING_HOLD' | 'HELD' | 'RELEASED' | 'PRINTING' | 'COMPLETED' | 'PARTIAL' | 'EXPIRED' | 'CANCELLED' | 'HOLD_FAILED';

const CHUYEN: Record<TrangThaiLenh, TrangThaiLenh[]> = {
  PENDING_HOLD: ['HELD', 'HOLD_FAILED'],
  HOLD_FAILED: ['HELD', 'EXPIRED', 'CANCELLED'],
  HELD: ['RELEASED', 'EXPIRED', 'CANCELLED'],
  RELEASED: ['PRINTING', 'COMPLETED', 'PARTIAL'],
  PRINTING: ['PRINTING', 'COMPLETED', 'PARTIAL'],
  COMPLETED: [],
  PARTIAL: [],
  EXPIRED: [],
  CANCELLED: [],
};

export function duocChuyen(tu: TrangThaiLenh, den: TrangThaiLenh) {
  return CHUYEN[tu].includes(den);
}

/** Mã lệnh ngắn dễ đọc tại máy, ví dụ P-24A81 (không dùng 0/O/1/I) */
export function sinhMaLenh(rand: () => number = Math.random) {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let s = '';
  for (let i = 0; i < 5; i++) s += chars[Math.floor(rand() * chars.length)];
  return 'P-' + s;
}
