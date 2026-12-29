# Smart-Lib

Hệ thống thư viện thông minh tích hợp in ấn của UTH. Thủ thư quản lý sách và giao dịch trên FE3. Bạn đọc dùng FE4 để tra cứu, đặt trước, theo dõi mượn trả, phí phạt và lệnh in.

| Mục đích | Cách chạy |
| --- | --- |
| Dùng cả hai web và hai API, kiểm tra dữ liệu giữa FE3 và FE4 | [Demo tích hợp](#demo-tích-hợp) |
| Chạy web quản trị và BE1 sau Traefik | [Docker Compose](#docker-compose) |

## Demo tích hợp

Cần Docker Desktop đang chạy hoặc Docker Engine, [uv](https://docs.astral.sh/uv/), Python 3.13 và Node.js kèm npm (khuyến nghị Node.js 22.12 trở lên).

Từ thư mục gốc của repo, cài thư viện cho hai web lần đầu và khi `package-lock.json` thay đổi.

```sh
npm ci --prefix fe3-web-quan-tri
npm ci --prefix fe4-web-ban-doc
```

Chạy lệnh sau từ thư mục gốc mỗi lần mở demo. Giữ terminal này mở trong khi sử dụng.

```sh
uv run --project be1-thu-vien-in-an python be1-thu-vien-in-an/scripts/demo_web.py
```

[Script demo](be1-thu-vien-in-an/scripts/demo_web.py) khởi động PostgreSQL 16 trong Docker, chạy migration và nạp dữ liệu mẫu cho từng backend. Hai API FastAPI chạy bằng môi trường Python của BE1. Hai web Vite chuyển yêu cầu `/api` đến cùng BE1. BE1 gọi BE2 qua HTTP với `BE2_MODE=http`.

| Dịch vụ | Địa chỉ | Tài khoản thử hoặc chức năng |
| --- | --- | --- |
| FE3 · Quản trị | [localhost:5173](http://localhost:5173) | Thủ thư `thuthu.cs1@truong.edu.vn` hoặc quản trị viên `quantri@truong.edu.vn` |
| FE4 · Bạn đọc | [localhost:5174](http://localhost:5174) | Sinh viên `anh.nm22@truong.edu.vn` hoặc `binh.tv23@truong.edu.vn` |
| BE1 · Swagger | [127.0.0.1:18301/docs](http://127.0.0.1:18301/docs) | Định danh, thư viện, in ấn và sự cố |
| BE2 · Swagger | [127.0.0.1:18302/docs](http://127.0.0.1:18302/docs) | Bảng giá, thanh toán, hỗ trợ vận hành và trợ lý AI |

### Kiểm tra dữ liệu giữa hai web

1. Mở FE3, đăng nhập bằng email thủ thư và thiết lập xác thực hai lớp theo hướng dẫn lần đầu.
2. Trong **Danh mục sách**, chọn **Thêm đầu sách**, nhập tên dễ tìm rồi lưu. Chọn cơ sở, nhập mã vạch chưa dùng và mã kệ, ví dụ `LM28`, rồi chọn **Thêm bản sách**.
3. Mở FE4 ở tab khác và đăng nhập bằng email sinh viên. Chọn **Khám phá**, tìm tên vừa nhập và mở chi tiết sách.
4. Với đầu sách mới có một bản đang sẵn sàng, FE4 sẽ hiện **Còn 1/1** và kệ **LM28** tại cơ sở đã chọn. Chọn **Xem và đặt trước** để kiểm tra điều kiện đặt trước.

Danh mục và tồn kho lấy từ BE1 sau khi đăng nhập. Kệ sách yêu thích lưu riêng theo tài khoản trên trình duyệt. Trong FE4, mục **Lệnh in** hiển thị hạn mức tháng và lịch sử in. Mục **Dữ liệu cá nhân** cho phép tải tệp JSON tổng hợp từ cả hai backend.

### Dừng và chạy lại

- Nhấn **Ctrl+C** để dừng hai web và hai API. Muốn dừng cả PostgreSQL, chạy `docker stop smartlib-web-demo`. Lệnh demo sẽ khởi động lại container khi cần.
- Hai database `demo1` và `demo2` dùng cổng `127.0.0.1:55438` và volume `smartlib-web-demo-data`. Dữ liệu vẫn còn sau khi dừng. Giữ kín tệp `be1-thu-vien-in-an/.demo/.env` do script tạo vì tệp chứa mật khẩu DB và khóa xác thực.
- Nếu cổng bị chiếm, dừng phiên cũ trước khi chạy lại. Kiểm tra [BE1](http://127.0.0.1:18301/health) và [kết nối DB của BE2](http://127.0.0.1:18302/health/ready) khi web không tải được dữ liệu.

**Chỉ dùng demo trên máy cá nhân.** Chế độ này bật đăng nhập thử, cho phép truy cập ngoài mạng thư viện, lưu file in trong RAM và giả lập thông báo đẩy. Nút giả lập trả phạt bị tắt. Không dùng thông tin cá nhân thật để thử.

## Docker Compose

[Compose ở gốc repo](compose.yml) chạy Traefik, PostgreSQL 18, BE1 và FE3. FE4 và BE2 chạy riêng. Với `.env.example` mặc định, BE1 dùng `BE2_MODE=fake`.

Nếu chưa có `.env`, sao chép `.env.example` thành `.env` bằng `Copy-Item .env.example .env` trong PowerShell hoặc `cp .env.example .env` trên Linux/macOS. Giữ nguyên cấu hình hiện có nếu đã tạo tệp này.

```sh
docker compose up -d --build
docker compose logs -f be1
```

| Địa chỉ mặc định | Dịch vụ |
| --- | --- |
| [localhost](http://localhost) | Web quản trị FE3 |
| [localhost/api/docs](http://localhost/api/docs) | Swagger BE1 qua Traefik |
| [adminer.localhost](http://adminer.localhost) | Adminer, máy chủ `db`, tài khoản trong `.env` |
| [localhost:8090](http://localhost:8090) | Bảng điều khiển Traefik |

[compose.override.yml](compose.override.yml) tự nạp khi phát triển, mở cổng DB 5432, BE1 cổng 8000, Adminer và bảng điều khiển Traefik. Dùng `docker compose down` để dừng cụm và giữ volume dữ liệu.

## Kiểm thử và CI

**Dùng database kiểm thử riêng.** Bộ test backend có thể dựng lại schema. Playwright tạo và dọn dữ liệu mượn trả, thanh toán và 2FA. Kiểm tra `TEST_DATABASE_URL` cho backend và `PLAYWRIGHT_DATABASE_URL` cho web trước khi chạy. Không trỏ vào DB demo cần giữ hoặc DB đang sử dụng.

| Thành phần | Lệnh trong thư mục tương ứng | GitHub Actions |
| --- | --- | --- |
| BE1 | `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run alembic check` | [be1.yml](.github/workflows/be1.yml) |
| BE2 | `uv run pytest` | [be2.yml](.github/workflows/be2.yml) |
| FE3 và FE4 | `npm run build`, `npm run test:e2e` | Xem README từng web để chuẩn bị môi trường |
| FE3 qua Compose | `docker compose --profile test run --rm playwright` tại gốc repo | [compose-playwright.yml](.github/workflows/compose-playwright.yml) |

## Tài liệu từng thành phần

| Backend | Web | Ứng dụng di động |
| --- | --- | --- |
| [BE1 · Thư viện và in ấn](be1-thu-vien-in-an/README.md) | [FE3 · Quản trị](fe3-web-quan-tri/README.md) | [FE1 · Android](fe1-android/README.md) |
| [BE2 · Thanh toán và AI](be2-vi-thanh-toan-ai/README.md) | [FE4 · Bạn đọc](fe4-web-ban-doc/README.md) | [FE2 · iOS](fe2-ios/README.md) |
