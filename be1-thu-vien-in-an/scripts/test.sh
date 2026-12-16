#!/usr/bin/env bash
# Chạy kiểm tra như CI: lint + pytest có độ phủ. Cần PostgreSQL (TEST_DATABASE_URL) cho test e2e.
set -euo pipefail
ruff check app tests
ruff format --check app tests
pytest --cov=app --cov-report=term-missing:skip-covered "$@"
