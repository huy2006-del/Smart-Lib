import { chiaMienPhi, demTrangChon, duocChuyen, sinhMaLenh, tinhSoTo, tinhTienTru } from '../domain/tinh-to';

describe('Đếm trang và tờ', () => {
  it('khoảng trang', () => {
    expect(demTrangChon('', 12)).toBe(12);
    expect(demTrangChon('1-3,5', 12)).toBe(4);
    expect(demTrangChon('1-3, 2-4', 12)).toBe(4);
    expect(() => demTrangChon('5-13', 12)).toThrow();
    expect(() => demTrangChon('abc', 12)).toThrow();
  });
  it('2 mặt: 1 tờ = 2 trang, làm tròn lên', () => {
    expect(tinhSoTo(12, 1, true)).toBe(6);
    expect(tinhSoTo(5, 2, true)).toBe(6);
    expect(tinhSoTo(5, 2, false)).toBe(10);
  });
});

describe('Ranh giới miễn phí (BRD 5.2)', () => {
  it('còn 3 tờ, in 5 tờ: 3 miễn phí, 2 tính tiền', () => expect(chiaMienPhi(5, 3, true)).toEqual({ free: 3, paid: 2 }));
  it('không thuộc ưu đãi', () => expect(chiaMienPhi(5, 3, false)).toEqual({ free: 0, paid: 5 }));
  it('in ít hơn số tờ miễn phí', () => expect(chiaMienPhi(2, 3, true)).toEqual({ free: 2, paid: 0 }));
});

describe('Trừ theo số tờ thực in (BRD 5.3)', () => {
  it('in xong 6 tờ, giữ 3 miễn phí, đơn giá 500', () =>
    expect(tinhTienTru(6, 3, 500, 1500)).toEqual({ freeUsed: 3, paidPrinted: 3, amount: 1500 }));
  it('kẹt giấy sau 4 tờ: chỉ trừ 1 tờ', () => expect(tinhTienTru(4, 3, 500, 1500)).toEqual({ freeUsed: 3, paidPrinted: 1, amount: 500 }));
  it('kẹt sau 2 tờ: không trừ tiền, chỉ dùng 2 tờ miễn phí', () => expect(tinhTienTru(2, 3, 500, 1500)).toEqual({ freeUsed: 2, paidPrinted: 0, amount: 0 }));
  it('không vượt số đã giữ', () => expect(tinhTienTru(10, 0, 500, 1500).amount).toBe(1500));
});

describe('Trạng thái lệnh', () => {
  it('chặn nhả lệnh đã hết hạn', () => expect(duocChuyen('EXPIRED', 'RELEASED')).toBe(false));
  it('HELD → RELEASED', () => expect(duocChuyen('HELD', 'RELEASED')).toBe(true));
  it('mã lệnh dạng P-XXXXX', () => expect(sinhMaLenh()).toMatch(/^P-[2-9A-Z]{5}$/));
});
