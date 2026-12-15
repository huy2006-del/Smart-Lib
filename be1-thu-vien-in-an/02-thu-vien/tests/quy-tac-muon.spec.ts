import { hanMoiKhiGiaHan, hanTra, kiemTraGiaHan, kiemTraMuon, tinhPhatTre } from '../domain/quy-tac-muon';

const sv = { id: 'p', max_items: 6, loan_days: 30, max_renewals: 1, renew_days: 15, fine_per_day: 1000 };
const base = {
  userStatus: 'ACTIVE', policy: sv, openLoans: 0, overdueLoans: 0, unpaidFines: 0, blockOnUnpaidFines: false,
  copyStatus: 'AVAILABLE', copyCampusId: 'cs1', campusId: 'cs1', heldForUserId: null, userId: 'u1',
};

describe('Quy tắc mượn (BRD 4.3)', () => {
  it('cho mượn khi đủ điều kiện', () => expect(kiemTraMuon(base)).toEqual([]));
  it('chặn khi đủ 6 cuốn', () => expect(kiemTraMuon({ ...base, openLoans: 6 })).toContain('MAX_ITEMS_REACHED'));
  it('chặn khi còn sách quá hạn', () => expect(kiemTraMuon({ ...base, overdueLoans: 1 })).toContain('HAS_OVERDUE'));
  it('chỉ chặn phạt chưa trả khi bật cấu hình', () => {
    expect(kiemTraMuon({ ...base, unpaidFines: 1 })).toEqual([]);
    expect(kiemTraMuon({ ...base, unpaidFines: 1, blockOnUnpaidFines: true })).toContain('HAS_UNPAID_FINES');
  });
  it('luận văn chỉ đọc tại chỗ', () => expect(kiemTraMuon({ ...base, policy: { ...sv, max_items: 0, loan_days: 0 } })).toContain('IN_LIBRARY_USE_ONLY'));
  it('sai cơ sở', () => expect(kiemTraMuon({ ...base, campusId: 'cs2' })).toContain('WRONG_CAMPUS'));
  it('tài khoản khóa', () => expect(kiemTraMuon({ ...base, userStatus: 'LOCKED' })).toContain('ACCOUNT_INACTIVE'));
  it('sách đang giữ cho người khác', () => {
    expect(kiemTraMuon({ ...base, copyStatus: 'ON_HOLD', heldForUserId: 'u2' })).toContain('RESERVED_FOR_OTHER');
    expect(kiemTraMuon({ ...base, copyStatus: 'ON_HOLD', heldForUserId: 'u1' })).toEqual([]);
  });
  it('hạn trả = hôm nay + 30 ngày', () => expect(hanTra('2026-12-15', sv)).toBe('2027-01-14'));
});

describe('Gia hạn', () => {
  const d = { homNay: '2026-12-15', hanTra: '2026-12-20', daTra: false, soLanGiaHan: 0, policy: sv, coNguoiDatTruoc: false };
  it('được gia hạn 15 ngày từ hạn cũ', () => {
    expect(kiemTraGiaHan(d)).toBeNull();
    expect(hanMoiKhiGiaHan('2026-12-20', sv)).toBe('2027-01-04');
  });
  it('không gia hạn khi quá hạn', () => expect(kiemTraGiaHan({ ...d, homNay: '2026-12-21' })).toBe('OVERDUE'));
  it('không gia hạn khi hết lượt', () => expect(kiemTraGiaHan({ ...d, soLanGiaHan: 1 })).toBe('MAX_RENEWALS'));
  it('không gia hạn khi có người đặt trước', () => expect(kiemTraGiaHan({ ...d, coNguoiDatTruoc: true })).toBe('HAS_RESERVATION'));
});

describe('Phạt trễ hạn', () => {
  it('1.000đ/ngày', () => expect(tinhPhatTre('2026-12-12', '2026-12-15', 1000)).toEqual({ soNgayTre: 3, soTien: 3000 }));
  it('trả đúng hạn không phạt', () => expect(tinhPhatTre('2026-12-15', '2026-12-15', 1000).soTien).toBe(0));
});
