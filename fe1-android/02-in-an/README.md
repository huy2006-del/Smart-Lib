# 02-in-an (TV3 - Vinh)

Nhánh: `feat/fe1-printing`

## Chức năng đã làm
- **UC-11**: Chọn file (kiểm tra định dạng PDF/Word/JPG/PNG và dung lượng <= 50MB), xin presigned URL (`POST /print-files`), PUT trực tiếp lên S3 không gắn Bearer token, báo complete (`POST /print-files/{id}/complete`) và xem trước (`GET /print-files/{id}/preview`).
- **UC-12 / UC-13**: Chọn cơ sở, số bản, khổ giấy A4/A3, màu, 1 mặt/2 mặt, khoảng trang; lấy báo giá (`POST /print-jobs/quote`) có tách tờ miễn phí / tờ tính tiền và kiểm tra hạn 15 phút; gửi lệnh (`POST /print-jobs`) kèm `Idempotency-Key` (dùng lại key khi retry), chuyển `payment` object cho TV4 khi lệnh có phí.
- **UC-14 / UC-16**: Xem danh sách & chi tiết lệnh (`GET /me/print-jobs`, `GET /print-jobs/{id}`), hủy lệnh (`POST /print-jobs/{id}/cancel`), nhả lệnh bằng mã QR máy in `SLP1.*` (`POST /print-jobs/release` kèm `Idempotency-Key`), kiểm tra chế độ sự cố (`GET /incidents/active`).
- **UC-19**: Màn hình báo sự cố tự động đính kèm mã lệnh, mã giao dịch, thời điểm và không gửi nội dung file.

## Phần đang chờ / blocker
- `expo-document-picker`, `expo-file-system`, `expo-camera`: chờ nhóm trưởng duyệt dependency & dev build (hiện trên web có thể chọn file thật, chế độ mock có sẵn file mẫu và mã QR mẫu để test).
- Google Drive Picker: chờ chốt cấu hình OAuth với BE1.
- API tạo phiếu sự cố (UC-19): chờ BE2 chốt endpoint (chế độ `api` sẽ báo blocker, không trả thành công giả).
- Luồng thanh toán MoMo/VietQR: đã hiển thị và giữ `payment` object sẵn sàng ghép sang màn thanh toán của TV4 (Mạnh).
