# FE 3 – Web quản trị (thủ thư, quản trị viên)

| Phần | Phạm vi |
| --- | --- |
| 01-thu-vien | Thủ thư: nhập sách, mượn/trả tại quầy, tra cứu bạn đọc. Quản trị: chính sách mượn, duyệt. |
| 02-in-an | Theo dõi lệnh in, máy in, agent; bật/tắt chế độ sự cố. |
| 03-vi-tai-khoan | Giao dịch, hoàn tiền, đối soát, bảng giá, tài khoản thủ thư. |
| 04-tro-ly-ai | Quản lý tài liệu cho AI, xem câu trả lời bị chấm không hữu ích. |

Mỗi phần có: screens, components, state, services.

## Code (đã có)

React 19 + Vite + TypeScript, gọi BE 1 qua `/api` (Traefik chuyển tiếp). Đăng nhập nhân sự có 2FA; menu bên trái hiện theo vai trò (khớp quyền ở BE 1, quản trị thấy hết). Phần dùng chung ở `src/chung` (`api.ts`, `dung-chung.tsx`: chọn cơ sở, báo lỗi, định dạng tiền/ngày).

| Màn | File | Vai trò |
| --- | --- | --- |
| Quầy mượn/trả: tra bạn đọc, cho mượn, nhận trả, sách đang mượn, khoản phạt (quản trị miễn phạt) | `01-thu-vien/screens/QuayMuonTra.tsx` | thủ thư |
| Danh mục sách: tra cứu, thêm đầu sách, thêm bản sách, chuyển kệ, báo mất/hỏng; nhập CSV hàng loạt (kiểm tra trước) | `01-thu-vien/screens/DanhMucSach.tsx` | thủ thư, hỗ trợ; nhập: quản trị |
| Bạn đọc: khóa/mở khóa có lý do, gắn thẻ | `01-thu-vien/screens/BanDoc.tsx` | thủ thư |
| Chính sách mượn: xem; thêm, kết thúc | `01-thu-vien/screens/ChinhSachMuon.tsx` | thủ thư; quản trị |
| Báo cáo thư viện theo khoảng ngày | `01-thu-vien/screens/BaoCao.tsx` | thủ thư (cơ sở mình), quản trị |
| Cơ sở và dải IP Wi-Fi | `01-thu-vien/screens/CoSoMang.tsx` | quản trị |
| Lệnh in tại cơ sở, lệnh treo, mở hoàn tiền | `02-in-an/screens/LenhIn.tsx` | thủ thư, kế toán, hỗ trợ |
| Chế độ in miễn phí khi sự cố (20 tờ/người, tự tắt sau 1 giờ) | `02-in-an/screens/CheDoSuCo.tsx` | xem: nhân sự; bật/tắt: quản trị |
| Hoàn tiền in lỗi: form theo lệnh và danh sách đối chiếu | `03-vi-tai-khoan/screens/HoanTien.tsx` | thủ thư, kế toán |
| Nhân sự: vai trò, cơ sở, mạng được phép, đặt lại 2FA, thu hồi | `03-vi-tai-khoan/screens/NhanSu.tsx` | quản trị |
| Yêu cầu dữ liệu cá nhân: duyệt / từ chối | `03-vi-tai-khoan/screens/YeuCauDuLieu.tsx` | quản trị |

Chưa làm: xung đột giao dịch offline (`/counter/conflicts`), báo cáo thất thu từng đợt sự cố, phần 04 trợ lý AI (chờ BE 2).

```bash
npm ci
npm run dev            # http://localhost:5173, /api chuyển sang BE 1 ở cổng 8000
npm run build          # kiểm kiểu + build
npm run test:e2e       # Playwright, mặc định vào http://localhost (cụm Docker)
```

Playwright trước mỗi lần chạy (`tests-e2e/chuan-bi.ts`) xóa 2FA của tài khoản test, trả cuốn sách dùng ở bài quầy, và tạo lại một lệnh in kẹt giấy mẫu (mã `E2E…`) để bài hoàn tiền chạy, nên chạy lặp nhiều lần được. Bài thủ thư đi qua danh mục, quầy mượn/trả, hoàn tiền; bài quản trị đi qua sự cố, chính sách, nhân sự, cơ sở. Chạy trong container giống CI: `docker compose --profile test run --rm playwright` ở thư mục gốc.
