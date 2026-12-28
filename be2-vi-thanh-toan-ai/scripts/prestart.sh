#!/usr/bin/env bash
# Chạy trước khi BE 2 nhận request: chờ PostgreSQL 18, nâng cấp bảng (Alembic), nạp seed nếu SEED_DEMO=true.
set -euo pipefail

python - <<'PY'
import time
from sqlalchemy import text
from app.core.db import engine

for _ in range(60):
    try:
        with engine.connect() as c:
            c.execute(text("SELECT 1"))
        break
    except Exception as e:  # noqa: BLE001
        print(f"Chờ PostgreSQL BE 2... ({e.__class__.__name__})")
        time.sleep(1)
else:
    raise SystemExit("Không kết nối được PostgreSQL BE 2")
PY

alembic upgrade head

if [ "${SEED_DEMO:-false}" = "true" ]; then
  python -m app.seed
fi
