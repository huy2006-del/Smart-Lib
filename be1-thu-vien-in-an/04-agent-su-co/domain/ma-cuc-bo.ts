import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

/**
 * Mã công tắc sự cố cục bộ (BRD 9, UC-50). BE 1 chỉ lưu bản băm scrypt, agent tải về qua heartbeat
 * và tự so khớp khi server trung tâm sập. Định dạng: scrypt$16384$<salt base64>$<hash base64>.
 */
const N = 16384;

export function bamMaCucBo(code: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(code, salt, 32, { N });
  return `scrypt$${N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function kiemTraMaCucBo(code: string, stored: string): boolean {
  const [alg, n, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const hash = Buffer.from(hashB64, 'base64');
  const got = scryptSync(code, Buffer.from(saltB64, 'base64'), hash.length, { N: Number(n) });
  return timingSafeEqual(hash, got);
}

/** Mã phải đủ mạnh: ít nhất 8 ký tự, có cả chữ và số */
export function maDuManh(code: string) {
  return code.length >= 8 && /\d/.test(code) && /[A-Za-z]/.test(code);
}
