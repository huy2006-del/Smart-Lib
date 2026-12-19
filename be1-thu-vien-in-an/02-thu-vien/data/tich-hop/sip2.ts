/**
 * Mã hóa / giải mã bản tin SIP2 (3M Standard Interchange Protocol v2.00). Hàm thuần, test không cần mạng.
 * Bản tin: mã 2 số + phần cố định + các trường "XX<giá trị>|", kết thúc bằng AY<số thứ tự>AZ<checksum> và \r.
 */

/** Ngày giờ SIP2: YYYYMMDDZZZZHHMMSS (ZZZZ = 4 khoảng trắng: giờ địa phương) */
export function ngaySip2(d = new Date()): string {
  const p = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}    ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Bảng mã trên đường truyền. Phần mềm thư viện tiếng Việt thường dùng UTF-8 (SIP2_ENCODING). */
export type BangMa = 'utf8' | 'latin1';

/** Checksum: tổng các byte, lấy bù hai 16 bit, 4 chữ số hex in hoa */
export function checksum(s: string, enc: BangMa = 'utf8'): string {
  let sum = 0;
  for (const ch of Buffer.from(s, enc)) sum += ch;
  return ((-sum) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

/** Gắn số thứ tự và checksum */
export function dongGoi(body: string, seq: number, enc: BangMa = 'utf8'): string {
  const s = `${body}AY${seq % 10}AZ`;
  return s + checksum(s, enc);
}

export function kiemTraChecksum(raw: string, enc: BangMa = 'utf8'): boolean {
  const i = raw.lastIndexOf('AZ');
  if (i < 0) return true; // máy chủ tắt checksum
  return checksum(raw.slice(0, i + 2), enc) === raw.slice(i + 2, i + 6).toUpperCase();
}

const DO_DAI_CO_DINH: Record<string, number> = {
  '94': 1, '98': 34, '24': 35, '64': 59, '12': 22, '10': 22, '30': 22, '18': 24, '38': 19, '96': 0,
};

export interface BanTin {
  code: string;
  fixed: string;
  fields: Record<string, string[]>;
}

export function docBanTin(raw: string): BanTin {
  const s = raw.replace(/[\r\n]+$/, '');
  const code = s.slice(0, 2);
  const n = DO_DAI_CO_DINH[code] ?? 0;
  const fixed = s.slice(2, 2 + n);
  const fields: Record<string, string[]> = {};
  const add = (k: string, v: string) => (fields[k] ??= []).push(v);
  for (const part of s.slice(2 + n).split('|')) {
    if (part.length < 2) continue;
    // phần cuối có thể là AY<n>AZ<xxxx> dính liền
    const m = /^AY(\d)AZ([0-9A-Fa-f]{4})$/.exec(part);
    if (m) {
      add('AY', m[1]);
      add('AZ', m[2]);
      continue;
    }
    add(part.slice(0, 2), part.slice(2));
  }
  return { code, fixed, fields };
}

export const truong = (b: BanTin, id: string) => b.fields[id]?.[0];

/** Hạn trả AH thường là ngày SIP2 hoặc YYYY-MM-DD, tùy phần mềm. Lấy 8 chữ số đầu nếu có. */
export function docHanTra(v?: string): string | undefined {
  if (!v) return undefined;
  const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(v.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

export interface CauHinhSip2 {
  institution: string;
  location: string;
  user: string;
  password: string;
}

export const banTin = {
  dangNhap: (c: CauHinhSip2) => `9300CN${c.user}|CO${c.password}|CP${c.location}|`,
  trangThaiMay: () => `9900302.00`,
  muon: (c: CauHinhSip2, patron: string, item: string, now = new Date()) =>
    `11NN${ngaySip2(now)}${ngaySip2(now)}AO${c.institution}|AA${patron}|AB${item}|AC|BON|BIN|`,
  tra: (c: CauHinhSip2, item: string, now = new Date()) =>
    `09N${ngaySip2(now)}${ngaySip2(now)}AP${c.location}|AO${c.institution}|AB${item}|AC|BIN|`,
  giaHan: (c: CauHinhSip2, patron: string, item: string, now = new Date()) =>
    `29NN${ngaySip2(now)}${ngaySip2(now)}AO${c.institution}|AA${patron}|AB${item}|BON|`,
  banSach: (c: CauHinhSip2, item: string, now = new Date()) => `17${ngaySip2(now)}AO${c.institution}|AB${item}|`,
  banDoc: (c: CauHinhSip2, patron: string, now = new Date()) => `63001${ngaySip2(now)}   Y      AO${c.institution}|AA${patron}|`,
  traPhi: (c: CauHinhSip2, patron: string, amount: number, txnId: string, now = new Date()) =>
    `37${ngaySip2(now)}0102VNDBV${amount}|AO${c.institution}|AA${patron}|BK${txnId}|`,
};
