import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'crypto';

/** TOTP theo RFC 6238 (HMAC-SHA1, 30 giây, 6 số), dùng được với Google Authenticator, Microsoft Authenticator. */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Ma(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Giai(s: string): Buffer {
  const clean = s.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('Chuỗi base32 không hợp lệ');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function taoBiMat(): string {
  return base32Ma(randomBytes(20));
}

/** Mã tại bước thời gian `step` (= floor(unix giây / 30)) */
export function maTaiBuoc(secretB32: string, step: number, digits = 6): string {
  const key = base32Giai(secretB32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', key).update(msg).digest();
  const off = h[h.length - 1] & 0xf;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

export function buocHienTai(now = Date.now()) {
  return Math.floor(now / 1000 / 30);
}

/**
 * Kiểm tra mã, cho lệch ±1 bước (đồng hồ điện thoại lệch). Trả bước khớp để chặn dùng lại mã cũ;
 * null nếu sai hoặc bước khớp không mới hơn lastStep.
 */
export function kiemTraMa(secretB32: string, code: string, lastStep: number, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const s = buocHienTai(now);
  for (const st of [s, s - 1, s + 1]) {
    if (st > lastStep && maTaiBuoc(secretB32, st) === code) return st;
  }
  return null;
}

export function otpauthUrl(issuer: string, account: string, secretB32: string) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Khóa AES-256 từ cấu hình: hex 64 ký tự, base64 32 byte, hoặc băm SHA-256 của chuỗi bất kỳ (dev) */
export function khoaMaHoa(raw: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  const b = Buffer.from(raw, 'base64');
  if (b.length === 32) return b;
  return createHash('sha256').update(raw).digest();
}

export function maHoa(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}

export function giaiMa(key: Buffer, s: string): string {
  const [v, iv, tag, data] = s.split('.');
  if (v !== 'v1') throw new Error('Sai định dạng');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
}
