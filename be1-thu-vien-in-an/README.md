# BE 1 – Thư viện lõi và In ấn

Backend cho định danh, thư viện, in ấn và agent tại cơ sở của Smart-Lib. Bám theo BRD v1.0, bộ sơ đồ (use case, ERD, sequence SQ-01 đến SQ-11) và mã UC-xx trong tài liệu *Phân tích yêu cầu theo actor*.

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

Mặc định `.env.example` chạy độc lập: BE 2 giả lập trong bộ nhớ (`BE2_MODE=fake`, ví mới có 50.000đ), file lưu trong RAM (`STORAGE_MODE=memory`), bật `/auth/dev-login` để FE đăng nhập thử không cần Google.

Tài khoản mẫu sau `npm run seed` (đăng nhập bằng `POST /auth/dev-login {"email": ...}`):

| Email | Vai trò |
| --- | --- |
| anh.nm22@truong.edu.vn | Sinh viên (thẻ `MG-0093381`) |
| binh.tv23@truong.edu.vn | Sinh viên |
| lan.gv@truong.edu.vn | Giảng viên |
| thuthu.cs1@truong.edu.vn | Thủ thư CS1 |
| quantri@truong.edu.vn | Quản trị |

Agent mẫu: header `Authorization: Agent 44e7dc39-f01c-5809-86f0-6e2e7541221a:dev-agent-secret-cs1`.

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
    chung/xac-thuc/          guard JWT, agent, token dịch vụ; phân quyền theo vai trò + cơ sở
    chung/be2/               hợp đồng gọi BE 2 (http thật + bản giả lập)
    chung/luu-tru/           kho file S3 / RAM
    chung/chong-trung.ts     Idempotency-Key
  01-dinh-danh-phan-quyen/   UC-01, 02, 03, 47
  02-thu-vien/               UC-04 đến 10, 30, 31, 41
  03-in-an/                  UC-11 đến 16, 18
  04-agent-su-co/            UC-14 (phía agent), 15, 37, 45, 50
  migrations/                SQL theo ERD 3.1 – 3.3
  scripts/                   migrate, seed, xuất OpenAPI
  test/                      test đầu cuối
```

Quy ước: `domain/` chứa quy tắc nghiệp vụ (file `quy-tac-*.ts`, `tinh-to.ts` là hàm thuần, test không cần DB), `data/` chứa truy vấn, `api/` chỉ nhận request, kiểm tra dữ liệu vào và gọi domain. Lỗi trả dạng `{ code, message, details }`, `code` cố định để FE hiện đúng thông báo.

## Các luồng đã làm

| Luồng | Endpoint chính |
| --- | --- |
| SQ-01 Đăng nhập Google | `POST /auth/google`, `/auth/refresh`, `GET /me`, `POST /me/consents` |
| UC-03 QR động | `POST /me/qr-token` (30 giây, dùng một lần) |
| SQ-02 Tự mượn / trả / gia hạn | `POST /loans`, `POST /returns`, `POST /loans/:id/renew`, `GET /me/loans` |
| UC-08 Đặt trước | `POST /reservations`, `GET /me/reservations` |
| SQ-11 Nhắc hạn, phạt | job 7:00 giờ VN; `GET /me/fines`, `POST /fines/:id/pay` |
| UC-31, SQ-09 Quầy và offline | `POST /counter/loans`, `/counter/returns`, `/counter/sync`, `/counter/conflicts` |
| UC-30, 41 Danh mục, chính sách | `/admin/titles`, `/admin/copies`, `/admin/catalog/import`, `/admin/loan-policies` |
| SQ-03 Tải file, xem giá, giữ tiền | `POST /print-files`, `/print-files/:id/complete`, `/print-jobs/quote`, `POST /print-jobs` |
| SQ-04 Nhả lệnh tại máy | `POST /agent/identify`, `/agent/jobs/:id/release`, `/agent/events` |
| UC-15 Nạp tại máy | `POST /agent/jobs/:id/topup-qr`, `/agent/jobs/:id/retry-hold` |
| SQ-06 Lệnh hết hạn | job mỗi 5 phút |
| SQ-08, UC-45, 50 Sự cố | `/admin/incidents`, `/incidents/active`, `/agent/offline-cache`, `/agent/incidents/sync` |
| Nội bộ cho BE 2 | `/internal/users/:id`, `/internal/print-jobs/:id`, `/internal/print-jobs/:id/refund-free-sheets` |

Danh sách đầy đủ ở `/docs` khi chạy, hoặc file `openapi.json`.

## Các điểm an toàn đã kiểm thử (BRD 10.3)

Test đầu cuối trong `test/luong-chinh.e2e.spec.ts` chạy trên PostgreSQL thật:

- Gửi lặp cùng `Idempotency-Key`: không tạo lượt mượn hoặc lệnh in thứ hai.
- Hai lệnh in cùng lúc với một số dư: chỉ một lệnh giữ được tiền.
- Truy cập file hoặc lệnh in của người khác bằng cách sửa đường dẫn: 404.
- Dùng lại QR đã chụp: bị từ chối.
- Tài khoản sinh viên gọi API quản trị: 403. Thủ thư thao tác cơ sở khác: 403.
- Agent nhả một lệnh hai lần: 409. Sự kiện in gửi lặp: bỏ qua theo `event_id`.
- BE 2 sập lúc trừ tiền: lệnh vẫn chốt đúng, tiền được trừ khi BE 2 lên lại, không trừ hai lần.

## Giả định đang dùng (chờ chốt, BRD mục 16)

Tất cả nằm trong `.env` hoặc bảng cấu hình, đổi không cần sửa code:

- Đơn vị tính là **tờ**, in 2 mặt thì 1 tờ = 2 trang.
- 3 tờ miễn phí/tháng chỉ cho **sinh viên**, chỉ **A4 đen trắng**, không cộng dồn (`FREE_SHEETS_*`).
- Lệnh in chờ 24 giờ, báo giá giữ 15 phút, sự cố tự tắt sau 4 giờ, hạn mức sự cố 20 tờ/người.
- Không khóa mượn vì phạt chưa trả, chỉ khóa khi còn sách quá hạn (`BLOCK_BORROW_ON_UNPAID_FINES=false`).
- Thủ thư tự miễn phạt tối đa 20.000đ, lớn hơn cần quản trị.
- Giai đoạn 1 trả sách đúng cơ sở mượn.
- Đồng bộ Google Directory: nhóm theo đơn vị tổ chức (`/SinhVien`, `/GiangVien`), mã số SV lấy từ `externalIds`. Cần xác nhận Workspace của trường có mã số SV không.
- Agent và adapter máy in tạm giao BE 1 (theo bảng phân team của BRD). Bản này mới có **phía server** cho agent; phần mềm agent chạy tại cơ sở là dự án riêng.

## Hợp đồng với BE 2

BE 1 gọi BE 2 qua `src/chung/be2/be2.http.ts`, mọi lệnh tiền có `Idempotency-Key` và header `X-Service-Token`:

| BE 1 gọi | Dùng khi |
| --- | --- |
| `POST /prices/quote` | Xem giá lệnh in |
| `POST /wallet/holds` | Gửi lệnh in, giữ tiền (402 nếu thiếu) |
| `POST /wallet/holds/{ref}/capture` | In xong / in dở, trừ theo số tờ thực in |
| `POST /wallet/holds/{ref}/release` | Hủy hoặc hết hạn lệnh |
| `POST /wallet/charges` | Trả phạt |
| `POST /topups/at-machine` | QR nạp tại máy |
| `POST /audit-logs` | Ghi nhật ký thao tác nhạy cảm |

Khi BE 2 chốt OpenAPI, chỉ cần sửa file `be2.http.ts`.

## Việc còn lại

- Gắn FCM/APNs thật cho `DichVuThongBao` (hiện chỉ ghi log).
- Xác thực hai lớp cho quản trị: kiểm tra claim từ Google khi trường bật 2FA bắt buộc.
- Phần mềm agent tại cơ sở + adapter theo hãng (sau khảo sát máy in tháng 1).
- Lệnh đã nhả mà agent mất liên lạc lâu: hiện có `GET /admin/print-jobs/stuck` để thủ thư kiểm tra, chưa tự xử lý.
