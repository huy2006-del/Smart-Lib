"""Xuất openapi.json của BE 2 cho BE 1 & 3 team FE: `uv run python scripts/xuat_openapi.py > openapi.json`."""

import json
import os
import sys

os.environ.setdefault("SCHEDULER_ENABLED", "false")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import tao_app  # noqa: E402

print(json.dumps(tao_app(chay_lich=False).openapi(), ensure_ascii=False, indent=2))
