# BE 2 – Ví, Thanh toán, Máy in, Phê duyệt, Audit & Trợ lý AI (Python 3.13 + FastAPI)

Phân hệ BE 2 của dự án **Smart-Lib** (Nhóm 7), xây dựng bằng **Python 3.13, FastAPI, SQLModel, Alembic, PostgreSQL 18, uv, pytest và Ruff** đồng bộ 100% chuẩn công nghệ và hợp đồng với BE 1 (`be1-thu-vien-in-an`).

## Chạy nhanh bằng Docker (khuyên dùng cho Demo)

```bash
cd be2-vi-thanh-toan-ai
cp .env.example .env          # Windows: copy .env.example .env
docker compose -f compose.be2.yml up -d --build
```
- Swagger UI: `http://localhost:3002/docs`
- Healthcheck DB: `http://localhost:3002/health/ready`
- Chạy kịch bản demo tự động 16 bước API không lỗi:
```bash
uv run python scripts/demo_api.py
```

## Chạy dev & kiểm thử trên máy Windows (PowerShell)

```powershell
cd be2-vi-thanh-toan-ai
copy .env.example .env
docker compose -f compose.be2.yml up -d --wait db-be2
uv sync
uv run alembic upgrade head
uv run python -m app.seed
uv run fastapi dev app/main.py --port 3002
```

Kiểm thử như CI:
```powershell
uv run ruff check app tests scripts
uv run ruff format --check app tests scripts
uv run pytest tests/unit -v
docker compose -f compose.be2.yml exec db-be2 psql -U smartlib_be2 -d postgres -c "CREATE DATABASE smartlib_be2_test;"
$env:TEST_DATABASE_URL = "postgresql+psycopg://smartlib_be2:doi-mat-khau-postgres-be2@localhost:5433/smartlib_be2_test"
$env:DATABASE_URL = $env:TEST_DATABASE_URL
uv run alembic upgrade head
uv run alembic check
uv run pytest -v --cov=app --cov-report=term-missing:skip-covered
```

## Cấu trúc thư mục (tách file theo thành viên tránh xung đột Git)

```
be2-vi-thanh-toan-ai/
  app/
    main.py                 Khởi động FastAPI, middleware X-Request-Id, /health, /health/ready
    models.py               Nạp đủ 20 bảng Pilot + idempotency_record cho Alembic
    seed.py                 Dữ liệu mẫu idempotent (bảng giá v1.0-default, 2 máy in SLP1.CS1-*, tài liệu AI)
    lich.py                 APScheduler (giờ VN, pg advisory lock) – JOB-06 (03:00) & chờ TV3 thêm JOB-03
    core/                   config, db, mau_bang, loi, thoi_gian, mang, bao_mat (JWT+2FA), chong_trung, openapi
    chung/                  be1_client (8 API /internal/*), phe_duyet_registry (SQ-07), du_lieu_ca_nhan (UC-22/49/JOB-06)
    bang_gia_so_cai/        TV2: bang_gia_routes.py, tinh_gia.py | TV3: vi_so_cai_routes.py
    cong_thanh_toan/        TV2: thanh_toan_routes.py | TV3: hoan_tien_routes.py
    tro_ly_ai/              TV5: routes.py (RAG nội bộ)
    ho_tro_van_hanh/        TV1: audit_routes, phe_duyet_routes, van_hanh_routes | TV4: may_in_routes | TV5: ho_tro_routes
    alembic/                Migration 0001 dựng đủ 20 bảng Pilot + trigger append-only
  scripts/                  prestart.sh, test.sh, xuat_openapi.py, demo_api.py
  tests/                    unit/ (không cần DB) + e2e/ (PostgreSQL 18 thật)
  KE_HOACH_NHOM7.md         Bảng phân công theo từng tuần cho cả 5 thành viên (TV1–TV5)
  CONTRIBUTING_GIT.md       Quy trình Git bắt buộc của PM
```
