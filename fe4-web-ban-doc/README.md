# FE 4 – Web bạn đọc (sinh viên, giảng viên, cán bộ)

| Phần | Phạm vi | Trạng thái |
| --- | --- | --- |
| 01-tra-cuu | Tìm sách, chi tiết sách (UC-04) | Người 3 |
| 02-tai-khoan | Đồng ý dữ liệu, đặt trước, đang mượn và gia hạn, phí phạt (UC-02, 07, 08, 10, 17) | Có |

React 19 + Vite + TypeScript, gọi BE 1 qua `/api`. Màu và thành phần lấy từ bộ mẫu giao diện (`src/chung/tokens.css`).

| Màn | File | Đường dẫn |
| --- | --- | --- |
| Đồng ý xử lý dữ liệu | `02-tai-khoan/screens/DongYDuLieu.tsx` | tự hiện khi chưa đồng ý; `#/tai-khoan/du-lieu` |
| Sách đang mượn, gia hạn | `02-tai-khoan/screens/DangMuon.tsx` | `#/tai-khoan/dang-muon` |
| Đặt trước của tôi | `02-tai-khoan/screens/DatTruocCuaToi.tsx` | `#/tai-khoan/dat-truoc` |
| Yêu cầu đặt trước | `02-tai-khoan/screens/DatTruocSach.tsx` | `#/dat-truoc/<id đầu sách>` |
| Phí phạt, thanh toán thử | `02-tai-khoan/screens/PhiPhat.tsx`, `components/ThanhToan.tsx` | `#/tai-khoan/phi-phat` |

## Ghép với trang tra cứu (Người 3)

- `src/App.tsx` và `src/chung/` chỉ là khung tối thiểu để chạy phần 02. Có khung chung thì giữ khung đó và gắn `<TaiKhoan />` cho `#/tai-khoan/...` và `#/dat-truoc/...`.
- Nút "Đặt trước" ở trang chi tiết sách chỉ cần liên kết tới `#/dat-truoc/<id đầu sách>`.

## Chạy

BE 1 chạy ở cổng 8000 (xem README của `be1-thu-vien-in-an`, hoặc `docker compose up -d` ở gốc repo), rồi:

```bash
npm ci
npm run dev          # http://localhost:5174, đăng nhập thử: anh.nm22@truong.edu.vn
npm run build        # kiểm kiểu + build
npm run test:e2e     # Playwright, máy tính và điện thoại; cần Postgres ở cổng 5432
```

Playwright vào DB bằng `PLAYWRIGHT_DATABASE_URL` (mặc định `postgres://smartlib:smartlib@localhost:5432/smartlib_be1`). Nếu đổi mật khẩu trong `.env` thì đặt biến này theo.

## Thanh toán thử

FE4 dùng cùng `BE1_URL` với FE3 (mặc định `http://127.0.0.1:8000`). BE1 gọi BE2 qua `BE2_MODE=http`. Đăng nhập rồi mở **Khám phá** để tra cứu theo tên, tác giả, ISBN hoặc chủ đề. Trang chi tiết lấy số bản và vị trí kệ theo cơ sở. Kệ đã lưu nằm trên trình duyệt theo từng tài khoản.

Nút **Giả lập đã trả tiền** và callback thử chỉ hoạt động trên Vite dev khi đặt `VITE_TEST_PAYMENT=true`. Chỉ bật với database kiểm thử riêng. Playwright bật cờ này khi tự khởi động Vite. Tắt phiên dev đang chạy trước khi chạy bộ test. Không dùng database đang sử dụng vì bài test tạo và dọn các giao dịch mẫu.

## Còn chờ

- Câu chữ đồng ý dữ liệu (`02-tai-khoan/services/noi-dung-dong-y.ts`) là bản nháp, cần nhà trường duyệt.
- Đăng nhập Google; hiện dùng đăng nhập thử của BE 1.
- Chưa có Dockerfile và chưa thêm vào `compose.yml`, chờ thống nhất khung với Người 3.
- BE 1 chưa kiểm đồng ý dữ liệu, tài khoản khóa và loại tài liệu ở `POST /reservations`; web đang chặn ở giao diện.
