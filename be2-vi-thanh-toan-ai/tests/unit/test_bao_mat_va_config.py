"""Unit test xác thực JWT, 2FA, mạng CIDR và quy tắc cấu hình (không cần PostgreSQL)."""

from __future__ import annotations

import time

import jwt
from fastapi.testclient import TestClient

from app.core.config import Settings, settings
from app.core.mang import chuan_ip, ip_trong_cidr
from app.main import tao_app

ADMIN_ID = "22222222-2222-4222-8222-222222222222"
LIB_ID = "11111111-1111-4111-8111-111111111111"
STU_ID = "33333333-3333-4333-8333-333333333333"


def _ky(payload: dict[str, object]) -> str:
    now = int(time.time())
    return jwt.encode({"iat": now, "exp": now + 900, **payload}, settings.JWT_SECRET, algorithm="HS256")


def test_config_gioi_han_phien_nhan_su_12_gio() -> None:
    s = Settings(STAFF_REFRESH_TOKEN_TTL=24)
    assert s.STAFF_REFRESH_TOKEN_TTL == 12


def test_mang_cidr_ipv4_va_ipv6_mapped() -> None:
    assert chuan_ip("::ffff:10.0.1.5") == "10.0.1.5"
    assert ip_trong_cidr("::ffff:10.0.1.5", "10.0.1.0/24") is True
    assert ip_trong_cidr("192.168.1.9", "10.0.1.0/24") is False


def test_chan_nhan_su_chua_2fa_va_sai_token() -> None:
    client = TestClient(tao_app(chay_lich=False))
    now = int(time.time())

    r0 = client.get("/audit-logs")
    assert r0.status_code == 401
    assert r0.json()["code"] == "UNAUTHORIZED"

    tok_no_mfa = _ky(
        {"sub": ADMIN_ID, "grp": "STAFF", "typ": "access", "role": "ADMIN", "mfa": False, "staff_since": now}
    )
    r1 = client.get("/audit-logs", headers={"Authorization": f"Bearer {tok_no_mfa}"})
    assert r1.status_code == 401
    assert r1.json()["code"] == "MFA_REQUIRED"

    tok_old = _ky(
        {
            "sub": ADMIN_ID,
            "grp": "STAFF",
            "typ": "access",
            "role": "ADMIN",
            "mfa": True,
            "staff_since": now - 13 * 3600,
        }
    )
    r2 = client.get("/audit-logs", headers={"Authorization": f"Bearer {tok_old}"})
    assert r2.status_code == 401
    assert r2.json()["code"] == "TOKEN_INVALID"

    tok_stu = _ky({"sub": STU_ID, "grp": "STUDENT", "typ": "access"})
    r3 = client.get("/audit-logs", headers={"Authorization": f"Bearer {tok_stu}"})
    assert r3.status_code == 403
    assert r3.json()["code"] == "FORBIDDEN"

    tok_lib = _ky(
        {"sub": LIB_ID, "grp": "STAFF", "typ": "access", "role": "LIBRARIAN", "mfa": True, "staff_since": now}
    )
    r4 = client.get("/audit-logs", headers={"Authorization": f"Bearer {tok_lib}"})
    assert r4.status_code == 403


def test_chan_nhan_su_ngoai_mang_cidr() -> None:
    client = TestClient(tao_app(chay_lich=False), client=("192.0.2.10", 50000))
    now = int(time.time())
    tok = _ky(
        {
            "sub": ADMIN_ID,
            "grp": "STAFF",
            "typ": "access",
            "role": "ADMIN",
            "mfa": True,
            "nets": ["10.10.0.0/16"],
            "staff_since": now,
        }
    )
    r = client.get("/audit-logs", headers={"Authorization": f"Bearer {tok}", "X-Forwarded-For": "203.0.113.5"})
    assert r.status_code == 403
    assert r.json()["code"] == "FORBIDDEN"


def test_khoa_vi_noi_bo_o_che_do_pilot() -> None:
    client = TestClient(tao_app(chay_lich=False))
    r = client.post("/wallet/holds", headers={"X-Service-Token": settings.SERVICE_TOKEN})
    assert r.status_code == 403
    assert r.json()["code"] == "WALLET_DISABLED"


def test_health_va_request_id_header() -> None:
    client = TestClient(tao_app(chay_lich=False))
    r = client.get("/health", headers={"X-Request-Id": "req-demo-01"})
    assert r.status_code == 200
    assert r.json()["service"] == "be2"
    assert r.headers.get("X-Request-Id") == "req-demo-01"
