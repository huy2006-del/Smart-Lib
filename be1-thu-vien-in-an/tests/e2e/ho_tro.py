"""Tiện ích cho test đầu cuối: dựng DB sạch + app, đăng nhập (kể cả 2FA nhân sự), gọi API như FE / như BE 2."""

from __future__ import annotations

import io
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient as FastAPITestClient
from httpx import Response
from pypdf import PdfWriter

from app.chung.be2.fake import Be2Fake
from app.chung.phu_thuoc import ctx
from app.core.db import db
from app.dinh_danh.domain.totp import buoc_hien_tai, ma_tai_buoc
from app.main import tao_app
from app.seed import seed
from app.thu_vien.data.tich_hop import dat_thu_vien_ngoai

GOC = Path(__file__).resolve().parents[2]
SERVICE_TOKEN = "test-service-token"


class TestClient(FastAPITestClient):
    """Mô phỏng proxy duy nhất được tin cậy trong tests/conftest.py."""

    def __init__(self, app: FastAPI) -> None:
        super().__init__(app, client=("192.0.2.10", 50000))


def lam_sach_db() -> None:
    """Xóa sạch DB test, chạy migration + seed."""
    db.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    cfg = Config(str(GOC / "alembic.ini"))
    cfg.set_main_option("script_location", str(GOC / "app" / "alembic"))
    command.upgrade(cfg, "head")
    seed()


@dataclass
class MoiTruong:
    client: TestClient
    be2: Be2Fake
    totp: dict[str, dict[str, Any]] = field(default_factory=dict)

    def api(self, token: str | None = None) -> Api:
        return Api(self.client, token)

    def noi_bo(self) -> Api:
        return Api(self.client, None, {"X-Service-Token": SERVICE_TOKEN})

    def dang_nhap(self, email: str) -> str:
        r = kiem(self.client.post("/auth/dev-login", json={"email": email}), 200)
        return r.json()["access_token"]

    def quen_totp(self, email: str) -> None:
        self.totp.pop(email, None)

    def dang_nhap_nhan_su(self, email: str) -> str:
        """Đăng nhập, thiết lập 2FA lần đầu, nhập mã TOTP; trả access token có quyền nhân sự."""
        t0 = self.dang_nhap(email)
        st = self.totp.get(email)
        if not st:
            s = kiem(self.api(t0).post("/auth/mfa/setup"), 201)
            st = {"secret": s.json()["secret"], "last": 0}
            self.totp[email] = st
        step = max(buoc_hien_tai(), st["last"] + 1)
        st["last"] = step
        v = kiem(self.api(t0).post("/auth/mfa/verify", json={"code": ma_tai_buoc(st["secret"], step)}), 200)
        return v.json()["access_token"]


def dung_moi_truong(ils: Any = None) -> MoiTruong:
    lam_sach_db()
    be2 = Be2Fake()
    ctx.dat_lai(be2=be2)
    dat_thu_vien_ngoai(ils)
    client = TestClient(tao_app(chay_lich=False))
    return MoiTruong(client=client, be2=be2)


class Api:
    def __init__(self, client: TestClient, token: str | None, headers: dict[str, str] | None = None) -> None:
        self.c = client
        self.h = dict(headers or {})
        if token:
            self.h["Authorization"] = f"Bearer {token}"

    def _h(self, idem: str | None, ip: str | None) -> dict[str, str]:
        h = dict(self.h)
        if idem:
            h["Idempotency-Key"] = idem
        if ip:
            h["X-Forwarded-For"] = ip
        return h

    def get(self, url: str, ip: str | None = None) -> Response:
        return self.c.get(url, headers=self._h(None, ip))

    def post(self, url: str, json: Any = None, idem: str | None = None, ip: str | None = None) -> Response:
        return self.c.post(url, json=json, headers=self._h(idem, ip))

    def put(self, url: str, json: Any = None) -> Response:
        return self.c.put(url, json=json, headers=self._h(None, None))

    def delete(self, url: str) -> Response:
        return self.c.delete(url, headers=self._h(None, None))


def kiem(r: Response, status: int) -> Response:
    """Kiểm mã trạng thái, in nội dung khi sai để dễ dò lỗi."""
    assert r.status_code == status, f"{r.request.method} {r.request.url} → {r.status_code} (mong {status}): {r.text}"
    return r


def pdf(trang: int) -> bytes:
    w = PdfWriter()
    for _ in range(trang):
        w.add_blank_page(width=595, height=842)
    b = io.BytesIO()
    w.write(b)
    return b.getvalue()


def tai_file(mt: MoiTruong, token: str, trang: int, ten: str = "BaoCao.pdf") -> dict[str, Any]:
    """Tải file như app: xin URL, PUT lên kho, báo xong, chờ BE xử lý."""
    buf = pdf(trang)
    init = kiem(
        mt.api(token).post(
            "/print-files", json={"original_name": ten, "content_type": "application/pdf", "size_bytes": len(buf)}
        ),
        201,
    ).json()
    key = init["upload_url"].split("/dev-storage/")[1]
    kiem(mt.client.put(f"/dev-storage/{key}", content=buf, headers={"content-type": "application/pdf"}), 200)
    kiem(mt.api(token).post(f"/print-files/{init['file_id']}/complete"), 200)
    for _ in range(100):
        f = mt.api(token).get(f"/print-files/{init['file_id']}").json()
        if f["status"] != "PROCESSING":
            return f
        time.sleep(0.05)
    raise AssertionError("Xử lý file quá lâu")
