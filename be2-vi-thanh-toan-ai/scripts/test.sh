#!/usr/bin/env bash
# Chạy kiểm tra như CI: Ruff (lint + format) + Pytest có độ phủ.
set -euo pipefail
uv run ruff check app tests scripts
uv run ruff format --check app tests scripts
uv run pytest --cov=app --cov-report=term-missing:skip-covered "$@"
