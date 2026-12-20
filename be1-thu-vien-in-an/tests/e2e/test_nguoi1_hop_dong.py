"""Kiểm phản hồi thật với kiểu OpenAPI bằng proxy thử nghiệm.

Có thể chạy toàn bộ E2E qua proxy này với pytest -p tests.e2e.test_nguoi1_hop_dong
-o usefixtures=proxy_kiem_hop_dong và ALLOW_ANY_NETWORK_IN_DEV=true cho cơ sở seed rỗng.
Chỉ chạy trên PostgreSQL test dùng một lần (TEST_DATABASE_URL).
"""

import re

import pytest


@pytest.fixture(scope="session")
def proxy_kiem_hop_dong():
    # Import sau conftest để lấy đúng DB test. Chỉ mô phỏng peer của TestClient,
    # mọi kiểm tra mạng, quyền, request và response của app vẫn chạy bình thường.
    from fastapi.testclient import TestClient
    from pydantic import TypeAdapter

    from app.core.config import settings
    from app.core.openapi import KET_QUA
    from tests.e2e import ho_tro

    assert settings.ENVIRONMENT == "test"
    seen = set()

    class ProxyTestClient(TestClient):
        def __init__(self, app):
            super().__init__(app, client=("192.0.2.10", 50000))
            self.operations = [
                (method.upper(), re.compile(re.sub(r"{[^}]+}", r"[^/]+", path)), op["operationId"])
                for path, item in app.openapi()["paths"].items()
                for method, op in item.items()
            ]

        def send(self, request, **kwargs):
            result = super().send(request, **kwargs)
            if result.is_success:
                for method, pattern, op_id in self.operations:
                    if method == request.method and pattern.fullmatch(request.url.path):
                        TypeAdapter(KET_QUA[op_id]).validate_json(result.content)
                        seen.add(op_id)
                        break
            return result

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(settings, "TRUSTED_PROXIES", ["192.0.2.10/32"])
        patch.setattr(ho_tro, "TestClient", ProxyTestClient)
        yield seen


@pytest.mark.db
def test_phan_hoi_dinh_danh():
    from app.dinh_danh.api.phan_hoi import HoSo
    from tests.e2e.ho_tro import dung_moi_truong, kiem

    mt = dung_moi_truong()
    api = mt.api(mt.dang_nhap("anh.nm22@truong.edu.vn"))
    HoSo.model_validate(kiem(api.get("/me"), 200).json())
    bad = kiem(api.post("/me/consents", {}), 400)
    assert bad.json()["code"] == "BAD_REQUEST"
