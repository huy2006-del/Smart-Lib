# 01-dinh-danh-phan-quyen

Đăng nhập Google, hồ sơ bạn đọc, ánh xạ số SV với thẻ từ/NFC/mã vạch, QR động, vai trò và phạm vi cơ sở, 2FA nhân sự, quyền dữ liệu cá nhân. UC-01, 02, 03, 22, 23, 24, 32, 38, 47, 49.

- `domain/xac-thuc.service.ts`: SQ-01, cấp access/refresh token (nhân sự 12 giờ), đồng bộ hồ sơ Google Directory mỗi 24 giờ.
- `domain/xac-thuc-hai-lop.service.ts` + `domain/totp.ts`: 2FA TOTP bắt buộc cho thủ thư, quản trị, kế toán. Secret mã hóa AES-256-GCM bằng `MFA_ENC_KEY`.
- `domain/ho-so.service.ts`: hồ sơ, quyền mượn/in (cần đồng ý dữ liệu), QR động dùng một lần, thẻ, nhân sự, khóa/mở khóa thủ công.
- `domain/du-lieu-ca-nhan.service.ts`: xuất dữ liệu, rút đồng ý, yêu cầu sửa/xóa, ẩn danh, job thời hạn lưu 2:30 giờ VN.
- `domain/google.ts`: xác minh ID token Google và đọc Directory.
- Guard phân quyền dùng chung ở `src/chung/xac-thuc/`.
