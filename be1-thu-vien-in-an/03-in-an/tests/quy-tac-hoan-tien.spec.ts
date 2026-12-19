import { DuLieuHoanTien, kiemTraHoanTien } from '../domain/quy-tac-hoan-tien';

const goc: DuLieuHoanTien = {
  jobStatus: 'PARTIAL', jobUserId: 'sv', amountCaptured: 5000, daHoan: false, coLogLoi: true,
  soTienDeNghi: 5000, nguoiDeNghi: 'thu-thu', nguoiDuyetLaQuanTri: false,
  soLanHoan30Ngay: 0, tongHoan30Ngay: 0, hanMucSoLan: 3, hanMucSoTien: 50_000,
};

describe('Quy tắc hoàn tiền in lỗi', () => {
  it('có log lỗi, trong hạn mức: thủ thư tự hoàn được', () => {
    expect(kiemTraHoanTien(goc)).toEqual({ ok: true, reasons: [], can_admin: false });
  });

  it('mỗi lệnh một lần, không vượt số đã trừ, không tự hoàn cho mình', () => {
    expect(kiemTraHoanTien({ ...goc, daHoan: true }).reasons).toContain('REFUND_ALREADY_DONE');
    expect(kiemTraHoanTien({ ...goc, soTienDeNghi: 5001 }).reasons).toContain('REFUND_EXCEEDS_JOB');
    expect(kiemTraHoanTien({ ...goc, nguoiDeNghi: 'sv' }).reasons).toContain('SELF_REFUND');
    // quản trị duyệt cũng không phá được ba quy tắc này
    expect(kiemTraHoanTien({ ...goc, daHoan: true, nguoiDuyetLaQuanTri: true }).ok).toBe(false);
  });

  it('không có log lỗi hoặc vượt hạn mức theo bạn đọc: cần quản trị', () => {
    const a = kiemTraHoanTien({ ...goc, coLogLoi: false, jobStatus: 'COMPLETED' });
    expect(a.reasons).toEqual(['NEEDS_ADMIN_NO_ERROR_LOG']);
    expect(kiemTraHoanTien({ ...goc, soLanHoan30Ngay: 3 }).reasons).toEqual(['NEEDS_ADMIN_READER_LIMIT']);
    expect(kiemTraHoanTien({ ...goc, tongHoan30Ngay: 46_000 }).reasons).toEqual(['NEEDS_ADMIN_READER_LIMIT']);
    expect(kiemTraHoanTien({ ...goc, soLanHoan30Ngay: 3, nguoiDuyetLaQuanTri: true }).ok).toBe(true);
  });

  it('lệnh chưa in xong thì chưa hoàn', () => {
    expect(kiemTraHoanTien({ ...goc, jobStatus: 'HELD' }).reasons).toContain('JOB_NOT_FINISHED');
  });
});
