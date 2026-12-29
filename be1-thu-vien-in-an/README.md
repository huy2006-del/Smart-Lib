# BE 1 – Thư viện lõi và In ấn

Backend cho định danh, thư viện, in ấn và chế độ sự cố của Smart-Lib. Bám theo BRD v1.2, bộ sơ đồ (use case, ERD, sequence SQ-01 đến SQ-11) và mã UC-xx trong tài liệu *Phân tích yêu cầu theo actor*.

**Công nghệ:** Python 3.13, FastAPI, SQLModel (ORM) + SQL thuần cho truy vấn phức tạp, Alembic (migration), PostgreSQL, uv (khóa phiên bản thư viện trong `uv.lock`), pytest, Ruff. Chạy trong Docker sau Traefik (xem `compose.yml` ở thư mục gốc).

Bản này viết lại từ bản NestJS (PR #1, #2), **giữ nguyên đường dẫn API, mã lỗi và quy tắc nghiệp vụ** để FE không phải đổi.

## Tích hợp BE 2 qua HTTP

Chạy `uv run alembic upgrade head` trước khi khởi động. Đặt `BE2_MODE=http`, cấu hình
`BE2_BASE_URL` và dùng cùng `SERVICE_TOKEN` với BE 2. Bật `SCHEDULER_ENABLED=true` để gửi bù.

Seed mới dùng ID CS1 `11111111-1111-4111-8111-111111111101` theo máy in mẫu BE 2.
Với DB cũ, kiểm tra bằng `SELECT id FROM campus WHERE code='CS1';`. Seed lại giữ nguyên ID.
Nếu khác, dùng DB demo mới rồi chạy migration và `uv run python -m app.seed`, hoặc nhờ quản trị
BE 2 gán máy in cho ID CS1 hiện có. Sao lưu và kiểm tra các liên kết trước khi thay đổi cấu hình.
Không sửa trực tiếp khóa chính hoặc xóa dữ liệu cũ. Thử lại `POST /print-jobs/release` sau khi đồng bộ.

`GET /me/data-export` trả thêm nhóm `be2`, trả 503 nếu không lấy đủ dữ liệu.
Khi duyệt xóa, trạng thái DONE xác nhận phần BE 1 đã commit. Kiểm tra việc còn chờ ở BE 2 bằng
`SELECT user_id, attempts, next_attempt_at FROM anonymize_outbox;`. Worker kiểm tra mỗi 30 giây,
thử lại không giới hạn với thời gian chờ tối đa một giờ. Áp dụng cả ẩn danh theo thời hạn lưu.
BE 2 chỉ cập nhật dữ liệu còn gắn với ID cũ nhưng thêm audit mỗi lần gọi, nên có thể trùng audit
khi phản hồi bị mất sau commit. Không chuyển sang fake khi còn yêu cầu thật trong hàng đợi.

## Chạy nhanh

### Demo FE3 và FE4 dùng chung dữ liệu trên máy

Mở Docker Desktop. Cài Node, uv và chạy `npm ci` trong từng thư mục web nếu chưa có `node_modules`.
Từ thư mục `be1-thu-vien-in-an`, chạy `uv run python scripts/demo_web.py`.
Script dùng Python của BE1 để chạy cả hai API, tự migrate và seed hai DB riêng trên PostgreSQL 16
(container `smartlib-web-demo`, cổng 55438). Dữ liệu PostgreSQL nằm trong volume `smartlib-web-demo-data`.
Giữ file khóa `.demo/.env` để đăng nhập lại cùng DB. Không commit hay chia sẻ file này.

- FE3 tại http://localhost:5173 dùng `thuthu.cs1@truong.edu.vn` và thiết lập 2FA lần đầu.
- FE4 tại http://localhost:5174 dùng `anh.nm22@truong.edu.vn`. Mở **Khám phá** để tìm tên sách vừa thêm ở FE3.
- BE1 tại http://127.0.0.1:18301/docs gọi BE2 tại http://127.0.0.1:18302/docs qua HTTP.

Ctrl+C dừng các web và API. Dùng `docker stop smartlib-web-demo` nếu muốn dừng cả DB.
Chỉ dùng trên máy cá nhân. Đăng nhập thử và bỏ giới hạn mạng được bật, file in lưu tạm trong RAM.
Để dùng DB của một môi trường khác, chạy riêng hai web bằng `npm run dev` với cùng biến `BE1_URL`
trỏ đến BE1 của môi trường đó, không kèm `/api`. Không chạy Playwright với DB đang sử dụng.

Cách 1, cả cụm bằng Docker (khuyên dùng, máy nào cũng giống nhau), ở thư mục gốc repo:

```bash
cp .env.example .env
docker compose up -d --build
# Web quản trị: http://localhost   API: http://localhost/api   Tài liệu API: http://localhost/api/docs
```

Cách 2, chỉ BE 1 trên máy (cần [uv](https://docs.astral.sh/uv/) và PostgreSQL, ví dụ `docker compose up -d db` ở thư mục gốc):

```bash
cd be1-thu-vien-in-an
uv sync                                   # cài đúng phiên bản trong uv.lock
export DATABASE_URL=postgresql+psycopg://smartlib:<mật khẩu trong .env>@localhost:5432/smartlib_be1
export AUTH_DEV_LOGIN=true SEED_DEMO=true
bash scripts/prestart.sh                  # alembic upgrade head + dữ liệu mẫu
uv run fastapi dev app/main.py            # http://localhost:8000/docs
```

Windows (PowerShell) đặt biến bằng `$env:DATABASE_URL="..."`.

Mặc định chạy độc lập: BE 2 giả lập trong bộ nhớ (`BE2_MODE=fake`, có 2 máy in mẫu với QR `SLP1.CS1-T1-01` và `SLP1.CS1-T2-02`), thu tiền theo từng lệnh (`PAYMENT_MODE=PER_JOB`), không nối phần mềm thư viện (`ILS_MODE=NONE`), file lưu trong RAM, bật `/auth/dev-login` để FE đăng nhập thử không cần Google.

Tài khoản mẫu (đăng nhập bằng `POST /auth/dev-login {"email": ...}`):

| Email | Vai trò |
| --- | --- |
| anh.nm22@truong.edu.vn | Sinh viên, mã 22510423 (thẻ `MG-0093381`) |
| binh.tv23@truong.edu.vn | Sinh viên |
| lan.gv@truong.edu.vn | Giảng viên |
| thuthu.cs1@truong.edu.vn | Thủ thư CS1 |
| quantri@truong.edu.vn | Quản trị |
| ketoan@truong.edu.vn | Kế toán (chỉ xem lệnh in, hoàn tiền, báo cáo) |

Nhân sự **bắt buộc 2FA**: sau `dev-login` gọi `POST /auth/mfa/setup` lấy secret, thêm vào Google Authenticator, rồi `POST /auth/mfa/verify {"code": "123456"}` để nhận token có `mfa=true`. Token chưa qua 2FA gọi API nhân sự nhận `401 MFA_REQUIRED`.

## Lệnh

| Lệnh | Việc |
| --- | --- |
| `uv run fastapi dev app/main.py` | Chạy dev, tự nạp lại |
| `bash scripts/prestart.sh` | Cập nhật bảng + dữ liệu mẫu (khi `SEED_DEMO=true`) |
| `uv run alembic revision --autogenerate -m "..."` | Sinh migration sau khi sửa model |
| `uv run pytest` | Toàn bộ test (test đầu cuối cần PostgreSQL, DB `smartlib_be1_test`) |
| `uv run pytest tests/unit` hoặc `-m "not db"` | Chỉ test quy tắc nghiệp vụ, không cần DB |
| `bash scripts/test.sh` | Như CI: ruff + pytest có độ phủ |
| `uv run python scripts/xuat_openapi.py > openapi.json` | Xuất OpenAPI cho 3 FE |

Test đầu cuối tự xóa và dựng lại DB test mỗi lần chạy. Đổi DB test bằng `TEST_DATABASE_URL`. Tạo DB test một lần: `createdb -U smartlib smartlib_be1_test` (hoặc `docker compose exec db createdb -U smartlib smartlib_be1_test`, hoặc qua Adminer ở http://adminer.localhost).

Trên Windows PowerShell:

```powershell
cd be1-thu-vien-in-an
uv sync --frozen
uv run pytest tests/unit -v                                   # không cần PostgreSQL
$env:TEST_DATABASE_URL = "postgresql+psycopg://smartlib:<mật khẩu>@localhost:5432/smartlib_be1_test"
$env:DATABASE_URL = $env:TEST_DATABASE_URL
uv run alembic upgrade head
uv run alembic check
uv run pytest -v --cov=app --cov-report=term-missing:skip-covered
```

## Cấu trúc

Giữ 4 phần như khung cũ, tên thư mục đổi sang dạng Python (`01-dinh-danh-phan-quyen` thành `app/dinh_danh`…), mỗi phần có `api / domain / data`, test gom ở `tests/`:

```
be1-thu-vien-in-an/
  app/
    main.py                 tạo app, gắn router, /health
    lich.py                 job định kỳ (APScheduler, giờ VN, pg advisory lock nên chạy nhiều bản sao vẫn an toàn)
    seed.py                 dữ liệu mẫu
    core/                   cấu hình (.env), DB, lỗi {code,message,details}, JWT + 2FA + phân quyền, Idempotency-Key, mạng thư viện
    chung/                  hợp đồng BE 2 (http thật + giả lập), kho file S3/RAM, thông báo đẩy
    dinh_danh/              UC-01, 02, 03, 22, 23, 24, 38, 47, 49 + 2FA nhân sự
    thu_vien/               UC-04 đến 10, 30, 31, 41 + adapter phần mềm thư viện (SIP2 / REST / CUSTOM)
    in_an/                  UC-11 đến 16, 18 + thu theo lệnh, quy tắc hoàn tiền
    may_in_su_co/           UC-14 (nhả lệnh bằng QR trên máy), 45; cổng nhận sự kiện máy in từ BE 2
    alembic/                migration (0001 = toàn bộ bảng theo ERD 3.1 – 3.3)
  tests/unit/               quy tắc nghiệp vụ, SIP2 với máy chủ giả, không cần DB
  tests/e2e/                kịch bản đầu cuối trên PostgreSQL thật
  scripts/                  prestart, test, xuất OpenAPI
```

Quy ước: `domain/` chứa quy tắc nghiệp vụ (`quy_tac_*.py`, `tinh_to.py` là hàm thuần), `data/` chứa model SQLModel và truy vấn, `api/` chỉ nhận request, kiểm dữ liệu vào (Pydantic) rồi gọi domain. Lỗi luôn trả `{ code, message, details }`, `code` cố định để FE hiện đúng thông báo. Dữ liệu vào sai trả `400 BAD_REQUEST`.

## Khác bản NestJS

- `expires_in` khi đăng nhập trả **số giây** (900) thay cho chuỗi `"15m"`.
- Bảng giữ nguyên tên cột; migration Alembic `0001` dựng lại đúng 5 file SQL cũ. `alembic check` trong CI bảo đảm model và DB không lệch.
- Máy in mẫu của BE 2 giả lập tự tra id cơ sở theo mã `CS1` trong DB.

## Các luồng, an toàn đã kiểm thử, giả định, hợp đồng BE 2

Giữ nguyên như bản NestJS (xem `tests/e2e/test_luong_chinh.py` để thấy từng điều kiện):

- Gửi lặp cùng `Idempotency-Key` không tạo lượt mượn hoặc lệnh in thứ hai. Hai lệnh in cùng lúc với một số dư ví: chỉ một lệnh giữ được tiền.
- Sửa đường dẫn để xem file / lệnh in người khác: 404. Sinh viên gọi API quản trị: 403. Thủ thư thao tác cơ sở khác: 403. Nhân sự chưa qua 2FA: 401 `MFA_REQUIRED`.
- Tự mượn hoặc nhả lệnh in từ mạng ngoài thư viện: 403 `OUTSIDE_LIBRARY_NETWORK`.
- Nhả lệnh hai lần, sự kiện in gửi lặp, sự kiện từ máy khác (`PRINTER_MISMATCH`) đều bị chặn.
- Hoàn tiền: mỗi lệnh một lần, không vượt số đã trừ, thủ thư không tự hoàn cho mình; không có log lỗi hoặc vượt hạn mức 3 lần / 100.000đ / 30 ngày theo bạn đọc thì cần quản trị duyệt.
- BE 2 sập lúc trừ / hoàn tiền: lệnh vẫn chốt đúng, tiền xử lý khi BE 2 lên lại, không làm hai lần.
- Hoàn tiền ghi nhận trên web quản trị (`POST /admin/print-jobs/{id}/refunds`): quản trị tự duyệt; BE 1 nhờ BE 2 hoàn về nguồn thanh toán (`transfer_status` PENDING → DONE). BE 2 sập lúc đó thì job 5 phút gọi lại với cùng Idempotency-Key `<refund_id>:manual-refund` (migration `0002`).

Quyết định đã chốt có trong cấu hình mặc định (`app/core/config.py`, test ở `tests/unit/test_in_an.py::test_mac_dinh_da_chot`): 3 tờ miễn phí/tháng cho mọi bạn đọc cả màu và A3, lệnh in chờ 24 giờ, sự cố tự tắt sau 1 giờ, hạn mức hoàn tiền 100.000đ, thu theo từng lệnh (ví để sau), thủ thư không miễn phạt, chỉ quản trị xử lý yêu cầu xóa dữ liệu, hạn mức in khi sự cố 20 tờ/người (`INCIDENT_DEFAULT_SHEET_LIMIT`, chốt 16/12).

Hợp đồng gọi BE 2 nằm ở `app/chung/be2/client.py` (giao diện) và `http.py` (bản thật). Khi BE 2 chốt OpenAPI chỉ cần sửa `http.py`.

## API thêm cho web quản trị (16/12)

| API | Ai dùng | Việc |
| --- | --- | --- |
| `GET /admin/fines?user_id=&status=` | thủ thư, kế toán, hỗ trợ | Khoản phạt của bạn đọc tại quầy |
| `GET /admin/copies?title_id=` hoặc `?barcode=` | thủ thư, hỗ trợ | Bản sách kèm id để chuyển kệ, báo mất/hỏng |
| `GET /admin/print-jobs/{id}/refund-check` | thủ thư, kế toán, hỗ trợ | Xem trước hoàn tiền: log lỗi, hạn mức 30 ngày, có cần quản trị |
| `POST /admin/print-jobs/{id}/refunds` | thủ thư, kế toán, hỗ trợ, quản trị | Ghi nhận hoàn tiền in lỗi |
| `GET /admin/print-refunds?campus_id=&from=&to=` | thủ thư, kế toán, hỗ trợ | Danh sách hoàn tiền để đối chiếu |

`GET /admin/staff` có thêm `mfa_enrolled` (đã cài 2FA hay chưa).

## Tích hợp phần mềm thư viện của trường

Chọn bằng `ILS_MODE`:

- `NONE`: BE 1 tự quản lý mượn trả (dev).
- `SIP2`: `app/thu_vien/data/tich_hop/sip2.py` nói SIP2 qua TCP (93, 63, 11, 09, 29, 17, 37).
- `REST`: `rest.py`, đường dẫn API đang là giả định.
- `CUSTOM`: **phần mềm thư viện riêng của trường (đã chốt 16/12)**. Khung ở `app/thu_vien/data/tich_hop/phan_mem_rieng.py`: viết thân 6 hàm (`muon`, `tra`, `gia_han`, `ban_sach`, `ban_doc`, `ghi_nhan_tra_phi`), nhận diện bạn đọc bằng **mã số SV**. Chưa viết thì mọi lời gọi trả 503 `ILS_UNAVAILABLE`, không cho mượn âm thầm.

Khi bật tích hợp, API quầy, biên mục, đặt trước, báo mất sách trả `409 MANAGED_BY_ILS` vì thủ thư làm trên phần mềm của trường.

## Việc còn lại

- Gắn FCM/APNs thật cho `DichVuThongBao` (hiện chỉ ghi log).
- Viết `phan_mem_rieng.py` khi có tài liệu phần mềm thư viện của trường.
- Công tắc cục bộ và in offline đầy đủ ở bản 1.5 (cần BE 2 làm phía agent).
