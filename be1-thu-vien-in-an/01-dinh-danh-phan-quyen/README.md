# 01-dinh-danh-phan-quyen

Đăng nhập Google, hồ sơ bạn đọc, ánh xạ số SV với thẻ từ/NFC/mã vạch, QR động, vai trò và phạm vi cơ sở. UC-01, 02, 03, 32, 47.

- `domain/xac-thuc.service.ts`: SQ-01, cấp access/refresh token, đồng bộ hồ sơ Google Directory mỗi 24 giờ.
- `domain/ho-so.service.ts`: hồ sơ, quyền mượn/in, đồng ý dữ liệu, QR động dùng một lần, thẻ, nhân sự.
- `domain/google.ts`: xác minh ID token Google và đọc Directory.
- Guard phân quyền dùng chung ở `src/chung/xac-thuc/`.
