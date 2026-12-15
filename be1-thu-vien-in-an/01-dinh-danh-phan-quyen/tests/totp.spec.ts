import { base32Giai, base32Ma, giaiMa, khoaMaHoa, kiemTraMa, maHoa, maTaiBuoc } from '../domain/totp';

describe('TOTP (RFC 6238)', () => {
  // Bí mật mẫu của RFC: ASCII "12345678901234567890"
  const secret = base32Ma(Buffer.from('12345678901234567890'));

  it('base32 mã hóa và giải mã ngược nhau', () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Giai(secret).toString()).toBe('12345678901234567890');
  });

  it('khớp vector kiểm thử RFC 6238 (SHA1, 6 số cuối)', () => {
    expect(maTaiBuoc(secret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(maTaiBuoc(secret, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(maTaiBuoc(secret, Math.floor(1234567890 / 30), 8)).toBe('89005924');
  });

  it('cho lệch ±1 bước, chặn dùng lại mã cũ', () => {
    const now = 1_800_000_000_000;
    const step = Math.floor(now / 30_000);
    const code = maTaiBuoc(secret, step);
    expect(kiemTraMa(secret, code, 0, now)).toBe(step);
    expect(kiemTraMa(secret, maTaiBuoc(secret, step - 1), 0, now)).toBe(step - 1);
    expect(kiemTraMa(secret, code, step, now)).toBeNull(); // đã dùng
    expect(kiemTraMa(secret, maTaiBuoc(secret, step - 3), 0, now)).toBeNull();
    expect(kiemTraMa(secret, '12ab56', 0, now)).toBeNull();
  });

  it('mã hóa bí mật AES-GCM, sai khóa thì không giải được', () => {
    const k = khoaMaHoa('dev-key');
    const enc = maHoa(k, secret);
    expect(enc).not.toContain(secret);
    expect(giaiMa(k, enc)).toBe(secret);
    expect(() => giaiMa(khoaMaHoa('khac'), enc)).toThrow();
  });
});
