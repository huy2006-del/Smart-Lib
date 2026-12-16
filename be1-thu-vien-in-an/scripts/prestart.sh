#!/usr/bin/env bash
# Chạy trước khi BE 1 nhận request: chờ DB, cập nhật bảng (Alembic), nạp dữ liệu mẫu nếu SEED_DEMO=true.
set -euo pipefail

python - <<'PY'
import time
from sqlalchemy import text
from app.core.db import engine

for i in range(60):
    try:
        with engine.connect() as c:
            c.execute(text("SELECT 1"))
        break
    except Exception as e:  # noqa: BLE001
        print(f"Chờ PostgreSQL... ({e.__class__.__name__})")
        time.sleep(1)
else:
    raise SystemExit("Không kết nối được PostgreSQL")
PY

alembic upgrade head

if [ "${SEED_DEMO:-false}" = "true" ]; then
  python -m app.seed
fi
