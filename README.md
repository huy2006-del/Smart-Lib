# Smart-Lib
Thư viện thông minh UTH

## Chạy cả dự án bằng Docker (mọi máy như nhau)

Cần [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows/macOS) hoặc Docker Engine (Linux). Không cần cài Python, Node hay PostgreSQL trên máy.

```bash
cp .env.example .env          # Windows: copy .env.example .env
docker compose up -d --build
```

| Địa chỉ | Là gì |
| --- | --- |
| http://localhost | Web quản trị (đăng nhập thử: `thuthu.cs1@truong.edu.vn`, `quantri@truong.edu.vn`) |
| http://localhost/api/docs | Tài liệu API BE 1 (Swagger) |
| http://adminer.localhost | Xem cơ sở dữ liệu (máy chủ `db`, tài khoản trong `.env`) |
| http://localhost:8090 | Bảng điều khiển Traefik |

Traefik là cổng vào duy nhất: `/api/*` chuyển sang BE 1, còn lại sang web. `compose.override.yml` chỉ dùng khi dev (mở cổng DB 5432, BE 1 cổng 8000 tự nạp lại khi sửa code, Adminer). Chạy thật: `docker compose -f compose.yml up -d` và đổi các giá trị `doi-...` trong `.env`.

Lệnh hay dùng:

```bash
docker compose logs -f be1                       # xem log BE 1
docker compose --profile test run --rm playwright # kiểm thử giao diện trong container Playwright
docker compose down                               # tắt (thêm -v để xóa luôn dữ liệu DB)
```

## Kiểm thử và CI

| Phần | Công cụ | Chạy tay | CI (GitHub Actions) |
| --- | --- | --- | --- |
| BE 1 | pytest + Ruff | `cd be1-thu-vien-in-an && uv run pytest` | `.github/workflows/be1.yml`: lint, kiểm migration khớp model, pytest trên PostgreSQL |
| Cả cụm + giao diện | Docker Compose + Playwright | `docker compose --profile test run --rm playwright` | `.github/workflows/compose-playwright.yml`: build image, dựng cụm sau Traefik, chạy Playwright |

Phiên bản thư viện được khóa (`uv.lock`, `package-lock.json`, tag image) nên máy này chạy được thì máy khác và CI cũng chạy được.

## Khung thư mục dự án

Mỗi khối chia đúng 4 phần. Mã UC-xx khớp tài liệu Phân tích yêu cầu theo actor.
BE 1 và FE 3 đã có code (FastAPI, React); các khối còn lại vẫn là khung, team tự chọn công nghệ.

```
be1-thu-vien-in-an/   BE 1 – Thư viện lõi và In ấn (FastAPI, chi tiết trong README của thư mục)
  app/dinh_danh/     01 Định danh, phân quyền, 2FA nhân sự
  app/thu_vien/      02 Thư viện
  app/in_an/         03 In ấn
  app/may_in_su_co/  04 Máy in, sự cố
  tests/             pytest (unit + e2e)
be2-vi-thanh-toan-ai/   BE 2 – Ví, Thanh toán và Trợ lý AI
  01-bang-gia-vi-so-cai/
    api/  domain/  data/  tests/
  02-cong-thanh-toan/
    api/  domain/  data/  tests/
  03-tro-ly-ai/
    api/  domain/  data/  tests/
  04-ho-tro-van-hanh/
    api/  domain/  data/  tests/
fe1-android/   FE 1 – App Android (bạn đọc)
  01-thu-vien/
    screens/  components/  state/  services/
  02-in-an/
    screens/  components/  state/  services/
  03-vi-tai-khoan/
    screens/  components/  state/  services/
  04-tro-ly-ai/
    screens/  components/  state/  services/
fe2-ios/   FE 2 – App iOS (bạn đọc)
  01-thu-vien/
    screens/  components/  state/  services/
  02-in-an/
    screens/  components/  state/  services/
  03-vi-tai-khoan/
    screens/  components/  state/  services/
  04-tro-ly-ai/
    screens/  components/  state/  services/
fe3-web-quan-tri/   FE 3 – Web quản trị (React + Vite + TypeScript)
  src/01-thu-vien/  src/02-in-an/  src/03-vi-tai-khoan/  src/04-tro-ly-ai/
    screens/  components/  state/  services/
  tests-e2e/        Playwright
```
