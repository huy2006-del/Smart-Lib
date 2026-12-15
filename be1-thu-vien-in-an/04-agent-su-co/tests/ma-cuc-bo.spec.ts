import { anTen } from '../domain/agent.service';
import { bamMaCucBo, kiemTraMaCucBo, maDuManh } from '../domain/ma-cuc-bo';

describe('Mã công tắc cục bộ', () => {
  it('băm và kiểm tra', () => {
    const h = bamMaCucBo('SuCo2026CS1');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(kiemTraMaCucBo('SuCo2026CS1', h)).toBe(true);
    expect(kiemTraMaCucBo('sai-ma-123', h)).toBe(false);
  });
  it('mã yếu bị từ chối', () => {
    expect(maDuManh('12345678')).toBe(false);
    expect(maDuManh('abc123')).toBe(false);
    expect(maDuManh('SuCo2026')).toBe(true);
  });
  it('che tên khi hiển thị tại máy', () => expect(anTen('Nguyễn Minh Anh')).toBe('N. M. Anh'));
});
