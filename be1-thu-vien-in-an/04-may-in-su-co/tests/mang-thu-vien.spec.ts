import { kiemTraMangThuVien } from '../../src/chung/mang-thu-vien';

const dbGia = (nets: string[] | null) => ({ one: async () => (nets === null ? null : { self_service_networks: nets }) }) as any;

describe('Chỉ nhận tự mượn và nhả lệnh in từ mạng thư viện', () => {
  it('trong dải IP Wi-Fi thư viện thì cho qua', async () => {
    await expect(kiemTraMangThuVien(dbGia(['10.20.0.0/16', '113.161.50.7/32']), 'cs', '10.20.3.4')).resolves.toBeUndefined();
    await expect(kiemTraMangThuVien(dbGia(['113.161.50.7/32']), 'cs', '::ffff:113.161.50.7')).resolves.toBeUndefined();
  });

  it('ngoài dải (ví dụ 4G ở nhà) thì chặn', async () => {
    await expect(kiemTraMangThuVien(dbGia(['10.20.0.0/16']), 'cs', '113.161.1.1')).rejects.toMatchObject({ code: 'OUTSIDE_LIBRARY_NETWORK' });
  });

  it('chưa cấu hình dải nào thì không giới hạn (dev)', async () => {
    await expect(kiemTraMangThuVien(dbGia([]), 'cs', '1.2.3.4')).resolves.toBeUndefined();
  });
});

describe('Dải Wi-Fi riêng của từng cơ sở', () => {
  const { kiemTraDanhSachCidr } = require('../../src/chung/mang-thu-vien');
  it('nhận CIDR hợp lệ không trùng cơ sở khác', () => {
    expect(() => kiemTraDanhSachCidr(['10.20.0.0/16', '113.161.50.7'], [{ code: 'CS2', nets: ['10.30.0.0/16'] }])).not.toThrow();
  });
  it('từ chối CIDR sai định dạng', () => {
    expect(() => kiemTraDanhSachCidr(['10.20.0.0/33'], [])).toThrow(expect.objectContaining({ code: 'INVALID_CIDR' }));
    expect(() => kiemTraDanhSachCidr(['abc'], [])).toThrow(expect.objectContaining({ code: 'INVALID_CIDR' }));
  });
  it('từ chối dải trùng hoặc chứa dải của cơ sở khác', () => {
    expect(() => kiemTraDanhSachCidr(['10.20.5.0/24'], [{ code: 'CS1', nets: ['10.20.0.0/16'] }])).toThrow(expect.objectContaining({ code: 'NETWORK_OVERLAP' }));
    expect(() => kiemTraDanhSachCidr(['10.0.0.0/8'], [{ code: 'CS1', nets: ['10.20.0.0/16'] }])).toThrow(expect.objectContaining({ code: 'NETWORK_OVERLAP' }));
  });
});
