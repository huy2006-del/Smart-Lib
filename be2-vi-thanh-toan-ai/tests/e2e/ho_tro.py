"""Tiện ích cho test đầu cuối (e2e) trên PostgreSQL 18 thật (đồng bộ chuẩn BE 1)."""

from __future__ import annotations

import time
from pathlib import Path

import jwt
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.db import db
from app.main import tao_app
from app.seed import seed

GOC = Path(__file__).resolve().parents[2]


def lam_sach_db() -> None:
    db.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    cfg = Config(str(GOC / "alembic.ini"))
    cfg.set_main_option("script_location", str(GOC / "app" / "alembic"))
    command.upgrade(cfg, "head")
    seed()


def ky_jwt(
    user_id: str,
    *,
    role: str | None = None,
    mfa: bool = True,
    grp: str = "STAFF",
    cps: list[str] | None = None,
) -> str:
    now = int(time.time())
    payload: dict[str, object] = {"sub": user_id, "grp": grp, "typ": "access", "iat": now, "exp": now + 3600}
    if role is not None:
        payload.update(
            {
                "role": role,
                "cps": cps or [],
                "nets": [],
                "mfa": mfa,
                "ver": 1,
                "staff_since": now,
            }
        )
    return jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")


def tao_client() -> TestClient:
    lam_sach_db()
    return TestClient(tao_app(chay_lich=False), client=("192.0.2.10", 50000))
