#!/usr/bin/env bash
# Chạy kiểm tra như CI: lint + format + pytest có độ phủ. Cần PostgreSQL (TEST_DATABASE_URL) cho test e2e.
set -euo pipefail
uv run ruff check app tests
uv run ruff format --check app tests
uv run pytest --cov=app --cov-report=term-missing:skip-covered "$@"
