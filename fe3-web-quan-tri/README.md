# FE 3 – Web quản trị (thủ thư, quản trị viên)

| Phần | Phạm vi |
| --- | --- |
| 01-thu-vien | Thủ thư: nhập sách, mượn/trả tại quầy, tra cứu bạn đọc. Quản trị: chính sách mượn, duyệt. |
| 02-in-an | Theo dõi lệnh in, máy in, agent; bật/tắt chế độ sự cố. |
| 03-vi-tai-khoan | Giao dịch, hoàn tiền, đối soát, bảng giá, tài khoản thủ thư. |
| 04-tro-ly-ai | Quản lý tài liệu cho AI, xem câu trả lời bị chấm không hữu ích. |

Mỗi phần có: screens, components, state, services.

## Code (đã có)

React 19 + Vite + TypeScript, gọi BE 1 qua `/api` (Traefik chuyển tiếp). Đã làm: đăng nhập nhân sự có 2FA, tra cứu sách (`src/01-thu-vien`), bật/tắt chế độ in miễn phí khi sự cố (`src/02-in-an`). Phần dùng chung ở `src/chung`.

```bash
npm ci
npm run dev            # http://localhost:5173, /api chuyển sang BE 1 ở cổng 8000
npm run build          # kiểm kiểu + build
npm run test:e2e       # Playwright, mặc định vào http://localhost (cụm Docker)
```

Playwright trước mỗi lần chạy xóa 2FA của tài khoản test trong DB (`tests-e2e/chuan-bi.ts`) để tự thiết lập lại, nên chạy lặp nhiều lần được. Chạy trong container giống CI: `docker compose --profile test run --rm playwright` ở thư mục gốc.
