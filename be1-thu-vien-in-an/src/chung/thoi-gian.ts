/**
 * Tiện ích thời gian theo giờ Việt Nam (UTC+7, không có giờ mùa hè).
 * Dùng cho tháng miễn phí, hạn trả, lịch nhắc.
 */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày theo giờ VN dạng YYYY-MM-DD */
export function ngayVN(d: Date = new Date()): string {
  return new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Tháng theo giờ VN dạng YYYY-MM (khóa của free_quota) */
export function thangVN(d: Date = new Date()): string {
  return ngayVN(d).slice(0, 7);
}

/** Cộng số ngày vào một ngày YYYY-MM-DD */
export function congNgay(ymd: string, days: number): string {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Số ngày từ a đến b (b - a), cả hai dạng YYYY-MM-DD */
export function soNgay(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

export function congGio(d: Date, hours: number): Date {
  return new Date(d.getTime() + hours * 3_600_000);
}

/** Chuẩn hóa giá trị DATE đọc từ pg (có thể là Date hoặc string) thành YYYY-MM-DD */
export function toYmd(v: unknown): string {
  if (v instanceof Date) return ngayVN(v);
  return String(v).slice(0, 10);
}
