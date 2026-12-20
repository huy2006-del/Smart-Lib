from unittest.mock import Mock

import pytest
from fastapi import Request

from app.core.bao_mat import ip_client
from app.core.config import settings
from app.core.loi import AppError
from app.core.mang import ip_trong_cidr, kiem_tra_mang_thu_vien


def test_chuoi_proxy(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXIES", ["192.0.2.0/24", "2001:db8::/48"])

    def ip(peer, xff):
        return ip_client(Request({"type": "http", "client": (peer, 1234), "headers": [(b"x-forwarded-for", xff)]}))

    assert ip("203.0.113.1", b"10.0.0.1") == "203.0.113.1"
    assert ip("::ffff:192.0.2.1", b"10.0.0.1, 203.0.113.1, 2001:db8::5") == "203.0.113.1"
    assert ip("192.0.2.1", b"10.0.0.1, malformed") == ""
    assert ip_trong_cidr("::ffff:a00:1", "10.0.0.0/8")
    assert ip_trong_cidr("10.0.0.1", "::ffff:10.0.0.0/104")
    assert ip_trong_cidr("2001:db8::1", "2001:db8::/48")


@pytest.mark.parametrize("env,allow", [("test", False), ("prod", True), ("production", True), ("local", True)])
def test_mang_rong(monkeypatch, env, allow):
    monkeypatch.setattr(settings, "ENVIRONMENT", env)
    monkeypatch.setattr(settings, "ALLOW_ANY_NETWORK_IN_DEV", allow)
    db = Mock()
    db.one.return_value = {"self_service_networks": []}
    with pytest.raises(AppError) as exc:
        kiem_tra_mang_thu_vien(db, "cs", "::1")
    assert exc.value.code == "OUTSIDE_LIBRARY_NETWORK"
