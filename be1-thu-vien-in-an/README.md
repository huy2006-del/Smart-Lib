# BE 1 – Thư viện lõi và In ấn

Backend cho định danh, thư viện, in ấn và chế độ sự cố của Smart-Lib. Bám theo BRD v1.1 (bản cân đối sau file *Vấn đề cần lưu ý*), bộ sơ đồ (use case, ERD, sequence SQ-01 đến SQ-11) và mã UC-xx trong tài liệu *Phân tích yêu cầu theo actor*.

**Công nghệ:** Node.js 22, TypeScript, NestJS 11, PostgreSQL 16 (SQL thuần qua `pg`, migration SQL), kho file chuẩn S3 (MinIO khi dev), OpenAPI tự sinh. Chạy được trong container ở mọi cloud trong nước (BRD 10.1).

## Chạy nhanh

```bash
cd be1-thu-vien-in-an
cp .env.example .env
docker compose up -d postgres        # hoặc PostgreSQL có sẵn
npm install
npm run migrate && npm run seed
npm run dev                          # http://localhost:3001, tài liệu API: /docs
```

Mặc định `.env.example` chạy độc lập: BE 2 giả lập trong bộ nhớ (`BE2_MODE=fake`, có sẵn 2 máy in mẫu với QR `SLP1.CS1-T1-01` và `SLP1.CS1-T2-02`), thu tiền theo từng lệnh (`PAYMENT_MODE=PER_JOB`), không nối phần mềm thư viện cũ (`ILS_MODE=NONE`), file lưu trong RAM, bật `/auth/dev-login` để FE đăng nhập thử không cần Google.

Tài khoản mẫu sau `npm run seed` (đăng nhập bằng `POST /auth/dev-login {"email": ...}`):

| Email | Vai trò |
| --- | --- |
| anh.nm22@truong.edu.vn | Sinh viên (thẻ `MG-0093381`) |
| binh.tv23@truong.edu.vn | Sinh viên |
| lan.gv@truong.edu.vn | Giảng viên |
| thuthu.cs1@truong.edu.vn | Thủ thư CS1 |
| quantri@truong.edu.vn | Quản trị |
| ketoan@truong.edu.vn | Kế toán (chỉ xem lệnh in, hoàn tiền, báo cáo) |

Nhân sự (thủ thư, quản trị, kế toán) **bắt buộc 2FA**: sau `dev-login` gọi `POST /auth/mfa/setup` lấy secret, thêm vào Google Authenticator, rồi `POST /auth/mfa/verify {"code": "123456"}` để nhận token có `mfa=true`. Token chưa qua 2FA gọi API nhân sự sẽ nhận `401 MFA_REQUIRED`.

## Lệnh

| Lệnh | Việc |
| --- | --- |
| `npm run dev` | Chạy dev, tự nạp lại |
| `npm run build && npm start` | Bản build |
| `npm run migrate` / `npm run seed` | Tạo bảng / dữ liệu mẫu |
| `npm test` | Toàn bộ test (cần PostgreSQL, DB `smartlib_be1_test`) |
| `npm run test:unit` | Chỉ test quy tắc nghiệp vụ, không cần DB |
| `npm run openapi` | Xuất `openapi.json` cho 3 FE |

Test đầu cuối tự xóa và dựng lại DB test mỗi lần chạy. Đổi DB test bằng biến `TEST_DATABASE_URL`.

## Cấu trúc

Giữ đúng 4 phần của khung, mỗi phần có `api / domain / data / tests`:

```
be1-thu-vien-in-an/
  src/                       khởi động app + phần dùng chung (src/chung)
    chung/xac-thuc/          guard JWT, 2FA nhân sự, token dịch vụ; phân quyền theo vai trò + cơ sở
    chung/be2/               hợp đồng gọi BE 2: giá, thanh toán, hoàn tiền, máy in, audit (http thật + giả lập)
    chung/mang-thu-vien.ts   chỉ cho tự mượn / nhả lệnh khi đứng trong mạng thư viện
    chung/luu-tru/           kho file S3 / RAM
    chung/chong-trung.ts     Idempotency-Key
  01-dinh-danh-phan-quyen/   UC-01, 02, 03, 22, 23, 24, 38, 47, 49 + 2FA nhân sự
  02-thu-vien/               UC-04 đến 10, 30, 31, 41 + adapter phần mềm thư viện cũ (SIP2/REST)
  03-in-an/                  UC-11 đến 16, 18 + thu theo lệnh, quy tắc hoàn tiền
  04-may-in-su-co/           UC-14 (nhả lệnh bằng QR trên máy), 45, 50; cổng nhận sự kiện từ BE 2
  migrations/                SQL theo ERD 3.1 – 3.3
  scripts/                   migrate, seed, xuất OpenAPI
  test/                      test đầu cuối
```

Quy ước: `domain/` chứa quy tắc nghiệp vụ (file `quy-tac-*.ts`, `tinh-to.ts` là hàm thuần, test không cần DB), `data/` chứa truy vấn, `api/` chỉ nhận request, kiểm tra dữ liệu vào và gọi domain. Lỗi trả dạng `{ code, message, details }`, `code` cố định để FE hiện đúng thông báo.

## Các luồng đã làm

| Luồng | Endpoint chính |
| --- | --- |
| SQ-01 Đăng nhập Google | `POST /auth/google`, `/auth/refresh`, `GET /me`, `POST /me/consents` |
| 2FA nhân sự | `POST /auth/mfa/setup`, `/auth/mfa/verify`, quản trị đặt lại `DELETE /admin/staff/:userId/mfa` |
| UC-03 QR động | `POST /me/qr-token` (30 giây, dùng một lần) |
| Wi-Fi thư viện từng cơ sở | `PUT /admin/campuses/:id/networks` (quản trị đặt dải, không trùng cơ sở khác), `GET /campuses/current` (app tự điền cơ sở) |
| Quyền dữ liệu (UC-22, 23, 24, 49) | `GET /me/data-export`, `POST /me/consents/withdraw`, `POST/GET /me/data-requests`, `GET /admin/data-requests`, `POST /admin/data-requests/:id/process` |
| UC-38 Khóa / mở khóa bạn đọc | `POST /admin/readers/:id/lock`, `/unlock` |
| SQ-02 Tự mượn / trả / gia hạn | `POST /loans`, `POST /returns` (không cần gửi cơ sở, BE 1 nhận theo Wi-Fi), `POST /loans/:id/renew`, `GET /me/loans` |
| UC-08 Đặt trước | `POST /reservations`, `GET /me/reservations` |
| SQ-11 Nhắc hạn, phạt | job 7:00 giờ VN; `GET /me/fines`, `POST /fines/:id/pay` |
| UC-31, SQ-09 Quầy và offline | `POST /counter/loans`, `/counter/returns`, `/counter/sync`, `/counter/conflicts` |
| UC-30, 41 Danh mục, chính sách | `/admin/titles`, `/admin/copies`, `/admin/catalog/import`, `/admin/loan-policies` |
| SQ-03 Tải file, xem giá, trả tiền | `POST /print-files`, `/print-files/:id/complete`, `/print-jobs/quote`, `POST /print-jobs` (trả về phiếu MoMo/VietQR) |
| SQ-04 Nhả lệnh tại máy | app quét QR dán trên máy: `POST /print-jobs/release` |
| SQ-05 Kết quả thanh toán | BE 2 gọi `/internal/payments/print-jobs/:id/succeeded`, `/failed`, `/internal/payments/fines/:id/succeeded` |
| Sự kiện in | BE 2 (agent) gửi `POST /internal/print-jobs/events` |
| SQ-07 Hoàn tiền | tự hoàn phần chưa in; thủ công qua `GET /internal/print-jobs/:id/refund-check`, `POST /internal/print-jobs/:id/refunds` |
| SQ-06 Lệnh hết hạn | job mỗi 5 phút (gồm lệnh chờ thanh toán quá 15 phút) |
| SQ-08, UC-45, 50 Sự cố rút gọn | `/admin/incidents`, `/incidents/active`, báo cáo `/admin/incidents/:id/report` |
| Thời hạn lưu | job 2:30 giờ VN ẩn danh dữ liệu quá hạn |

Danh sách đầy đủ ở `/docs` khi chạy, hoặc file `openapi.json`.

## Các điểm an toàn đã kiểm thử (BRD 10.3)

Test đầu cuối trong `test/luong-chinh.e2e.spec.ts` chạy trên PostgreSQL thật:

- Gửi lặp cùng `Idempotency-Key`: không tạo lượt mượn hoặc lệnh in thứ hai.
- Hai lệnh in cùng lúc với một số dư: chỉ một lệnh giữ được tiền.
- Truy cập file hoặc lệnh in của người khác bằng cách sửa đường dẫn: 404.
- Dùng lại QR đã chụp: bị từ chối.
- Tài khoản sinh viên gọi API quản trị: 403. Thủ thư thao tác cơ sở khác: 403.
- Nhả lệnh hai lần: lần sau không có lệnh để nhả. Sự kiện in gửi lặp: bỏ qua theo `event_id`. Sự kiện từ máy khác máy đã nhả: `PRINTER_MISMATCH`.
- Tự mượn hoặc nhả lệnh từ mạng ngoài thư viện: 403 `OUTSIDE_LIBRARY_NETWORK`.
- Nhân sự chưa qua 2FA gọi API quản trị: 401 `MFA_REQUIRED`.
- Hoàn tiền: mỗi lệnh một lần, không vượt số tiền lệnh, thủ thư không tự hoàn cho mình, không có log lỗi hoặc vượt hạn mức bạn đọc thì chuyển quản trị duyệt.
- BE 2 sập lúc trừ hoặc hoàn tiền: lệnh vẫn chốt đúng, tiền được xử lý khi BE 2 lên lại, không làm hai lần.
- Phần mềm thư viện cũ (giả lập) chặn mượn: không tạo lượt mượn bên BE 1. Test riêng ở `test/tich-hop-thu-vien.e2e.spec.ts`.

## Giả định đang dùng (chờ chốt, BRD mục 16)

Tất cả nằm trong `.env` hoặc bảng cấu hình, đổi không cần sửa code:

- Đơn vị tính là **tờ** (đã chốt), in 2 mặt thì 1 tờ = 2 trang.
- 3 tờ miễn phí/tháng cho **mọi bạn đọc** (sinh viên, giảng viên, cán bộ), áp dụng cả **in màu và A3** (đã chốt), không cộng dồn (`FREE_SHEETS_*`). Test đầu cuối dùng quy tắc hẹp (xem `test/setup-env.ts`) để có cả phần miễn phí lẫn phần trả tiền.
- Lệnh in chờ 24 giờ, sự cố tự tắt sau 1 giờ (cả hai đã chốt), báo giá giữ 15 phút, hạn mức sự cố 20 tờ/người (chờ thống nhất).
- Không khóa mượn vì phạt chưa trả, chỉ khóa khi còn sách quá hạn (`BLOCK_BORROW_ON_UNPAID_FINES=false`).
- Thủ thư **không** được miễn phạt, chỉ quản trị (đã chốt).
- Giai đoạn 1 trả sách đúng cơ sở mượn.
- Đồng bộ Google Directory: nhóm theo đơn vị tổ chức (`/SinhVien`, `/GiangVien`), mã số SV lấy từ `externalIds`. Cần xác nhận Workspace của trường có mã số SV không.
- Thu theo từng lệnh in (MoMo/VietQR) là mặc định. Ví nội bộ vẫn giữ trong code (`PAYMENT_MODE=WALLET`), chỉ bật khi có giấy phép NHNN.
- Phần mềm thư viện của trường là phần mềm riêng (`ILS_MODE=CUSTOM`), nhận diện bạn đọc bằng mã số SV. Adapter để BE 1 tự nối khi có tài liệu.
- Hoàn tiền tự động tối đa 3 lần hoặc **100.000đ** mỗi bạn đọc trong 30 ngày (`REFUND_*`, 100.000đ đã chốt).
- Lưu lịch sử mượn 24 tháng, lệnh in 12 tháng, tài khoản không hoạt động 12 tháng, thông báo 90 ngày rồi ẩn danh (`RETENTION_*`).
- Phải đồng ý xử lý dữ liệu mới được mượn và in. Rút đồng ý thì khóa mượn/in, không xóa dữ liệu đang cần cho nghĩa vụ còn lại (sách đang mượn, phạt chưa trả).
- Chỉ quản trị xử lý yêu cầu xóa dữ liệu.
- Mỗi cơ sở một dải IP Wi-Fi riêng, quản trị nhập trên web (`PUT /admin/campuses/:id/networks`). App không cần chọn cơ sở: BE 1 nhận cơ sở theo IP. Cơ sở chưa có dải thì chưa giới hạn (dùng khi dev).
- Agent, adapter máy in, mã QR dán trên máy và đối soát thanh toán thuộc **BE 2**. BE 1 chỉ giữ hàng đợi lệnh, quy tắc nhả lệnh và chế độ sự cố.

## Hợp đồng với BE 2

BE 1 gọi BE 2 qua `src/chung/be2/be2.http.ts`, mọi lệnh tiền có `Idempotency-Key` và header `X-Service-Token`:

| BE 1 gọi | Dùng khi |
| --- | --- |
| `POST /prices/quote` | Xem giá lệnh in |
| `POST /payments` | Tạo giao dịch MoMo/VietQR cho một lệnh in hoặc khoản phạt |
| `POST /payments/{ref}/refunds` | Hoàn phần chưa in, hủy, hết hạn, hoặc hoàn thủ công |
| `GET /printers/by-qr/{qr}` | Tra máy in từ QR dán trên máy |
| `POST /printers/{id}/jobs` | Đẩy lệnh đã nhả xuống agent của máy đó |
| `POST /wallet/holds`, `/capture`, `/release`, `POST /wallet/charges` | Chỉ khi `PAYMENT_MODE=WALLET` |
| `POST /audit-logs` | Ghi nhật ký thao tác nhạy cảm |

BE 2 gọi BE 1 (header `X-Service-Token`): `/internal/payments/...` báo kết quả thanh toán, `/internal/print-jobs/events` chuyển sự kiện từ agent, `/internal/print-jobs/:id/refund-check` và `/refunds` khi kế toán hoặc hỗ trợ hoàn tiền, `/internal/users/:id` và `/internal/print-jobs/:id` để tra cứu.

Khi BE 2 chốt OpenAPI, chỉ cần sửa file `be2.http.ts`.

## Tích hợp phần mềm thư viện cũ

Nhà trường giữ phần mềm thư viện đang dùng (phần mềm tự viết, chưa rõ giao thức), BE 1 không thay thế. Chọn bằng `ILS_MODE`:

- `NONE`: BE 1 tự quản lý mượn trả (dùng khi dev hoặc nếu trường không có phần mềm).
- `SIP2`: `02-thu-vien/data/tich-hop/sip2.adapter.ts` nói chuyện SIP2 qua TCP (93 đăng nhập, 63 thông tin bạn đọc, 11 mượn, 09 trả, 29 gia hạn, 17 thông tin sách, 37 thanh toán phí).
- `REST`: `rest.adapter.ts`, đường dẫn API đang là giả định, sửa khi biết phần mềm cụ thể.
- `CUSTOM`: **phần mềm thư viện riêng của trường (đã chốt 16/12)**. Khung ở `02-thu-vien/data/tich-hop/phan-mem-rieng.adapter.ts`: viết thân 6 hàm (`muon`, `tra`, `giaHan`, `banSach`, `banDoc`, `ghiNhanTraPhi`) theo quy ước ghi trong file, nhận diện bạn đọc bằng **mã số SV**. Chưa viết thì mọi lời gọi trả 503 `ILS_UNAVAILABLE`, không cho mượn âm thầm.

Khi bật tích hợp, phần mềm cũ là nguồn chuẩn. BE 1 chỉ giữ bản sao lượt mượn để app hiển thị, nhắc hạn và thu phí qua MoMo. Các API quầy, danh mục, đặt trước, báo mất sách trả `409 MANAGED_BY_ILS` vì thủ thư làm trên phần mềm cũ.

## Việc còn lại

- Gắn FCM/APNs thật cho `DichVuThongBao` (hiện chỉ ghi log).
- Viết `phan-mem-rieng.adapter.ts` khi có tài liệu phần mềm thư viện của trường.
- Lệnh đã nhả mà máy mất liên lạc lâu: hiện có `GET /admin/print-jobs/stuck` để thủ thư kiểm tra, chưa tự xử lý.
- Công tắc cục bộ và in offline đầy đủ chuyển sang bản 1.5 (cần BE 2 làm phía agent trước).
