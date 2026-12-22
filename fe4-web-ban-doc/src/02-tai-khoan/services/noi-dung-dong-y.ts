/**
 * Nội dung đồng ý xử lý dữ liệu theo từng phiên bản (CONSENT_VERSION ở BE 1).
 * BẢN NHÁP, chờ nhà trường duyệt câu chữ. Thời hạn lưu lấy từ RETENTION_* trong app/core/config.py của BE 1.
 * Đổi nội dung thì tăng CONSENT_VERSION và thêm mục mới, không sửa phiên bản bạn đọc đã đồng ý.
 */
export const NOI_DUNG_DONG_Y: Record<string, { muc: string; y: string[] }[]> = {
  '2026-09': [
    {
      muc: 'Dữ liệu thư viện dùng',
      y: [
        'Họ tên, email trường, mã số, nhóm bạn đọc và mã thẻ.',
        'Lượt mượn trả, đặt trước, phí phạt và lệnh in của bạn.',
      ],
    },
    {
      muc: 'Dùng để làm gì',
      y: ['Cho mượn, nhắc hạn, giữ sách đặt trước, in tài liệu.', 'Tính và thu phí phạt, tiền in.'],
    },
    {
      muc: 'Lưu trong bao lâu',
      y: [
        'Lịch sử mượn: 24 tháng. Lệnh in: 12 tháng. Thông báo: 90 ngày.',
        'Tài khoản ngừng hoạt động: 12 tháng.',
      ],
    },
    {
      muc: 'Quyền của bạn',
      y: ['Xem và tải dữ liệu của mình, yêu cầu sửa hoặc xóa.', 'Rút đồng ý bất cứ lúc nào. Khi đó bạn không mượn và in mới được.'],
    },
  ],
}
