import { coQuyenCoSo, ipTrongCidr } from '../../src/chung/xac-thuc/nguoi-dung';

describe('Phân quyền theo cơ sở', () => {
  const thuThu = { id: 'u', group: 'STAFF' as const, role: 'LIBRARIAN' as const, campusIds: ['cs1'], networks: [] };
  it('thủ thư chỉ thao tác cơ sở của mình', () => {
    expect(coQuyenCoSo(thuThu, 'cs1')).toBe(true);
    expect(coQuyenCoSo(thuThu, 'cs2')).toBe(false);
  });
  it('quản trị thấy cả 5 cơ sở', () => expect(coQuyenCoSo({ ...thuThu, role: 'ADMIN', campusIds: [] }, 'cs5')).toBe(true));
  it('bạn đọc không có quyền nhân sự', () => expect(coQuyenCoSo({ ...thuThu, role: undefined }, 'cs1')).toBe(false));
});

describe('Hạn chế mạng đăng nhập', () => {
  it('IPv4 trong CIDR', () => {
    expect(ipTrongCidr('10.1.4.22', '10.1.0.0/16')).toBe(true);
    expect(ipTrongCidr('::ffff:10.1.4.22', '10.1.0.0/16')).toBe(true);
    expect(ipTrongCidr('10.2.0.1', '10.1.0.0/16')).toBe(false);
    expect(ipTrongCidr('192.168.1.5', '192.168.1.5')).toBe(true);
  });
});
