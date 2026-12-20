from datetime import timedelta

import pytest

from app.core.bao_mat import AuthUser, giai_token, ky_token
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError
from app.core.thoi_gian import bay_gio
from app.dinh_danh.domain import hai_lop, ho_so
from app.dinh_danh.domain.totp import buoc_hien_tai, ma_tai_buoc
from tests.e2e.ho_tro import dung_moi_truong, kiem

pytestmark = pytest.mark.db
EMAIL = "quantri@truong.edu.vn"


def test_gioi_han_phien_va_thu_hoi():
    mt = dung_moi_truong()
    t = mt.dang_nhap_nhan_su(EMAIL)
    claims = giai_token(t)
    uid = claims["sub"]
    claims.update(typ="refresh", staff_since=int(bay_gio().timestamp()) - 3600)

    def refresh():
        return mt.client.post("/auth/refresh", json={"refresh_token": ky_token(claims, timedelta(minutes=1))})

    data = kiem(refresh(), 200).json()
    assert giai_token(data["refresh_token"])["staff_since"] == claims["staff_since"]
    claims["staff_since"] -= 11 * 3600
    assert kiem(refresh(), 401).json()["code"] == "TOKEN_INVALID"
    db.exec("UPDATE staff_account SET role='SUPPORT_L2' WHERE user_id=:u", {"u": uid})
    kiem(mt.api(t).get("/admin/staff"), 403)
    ho_so.dat_nhan_su(uid, "ADMIN", [], [])
    kiem(mt.api(t).get("/me"), 401)
    kiem(mt.client.post("/auth/refresh", json={"refresh_token": data["refresh_token"]}), 401)
    t = mt.dang_nhap_nhan_su(EMAIL)
    ho_so.xoa_nhan_su(uid)
    ho_so.dat_nhan_su(uid, "ADMIN", [], [])
    kiem(mt.api(t).get("/me"), 401)


def test_khoa_tam_va_reset(monkeypatch):
    mt = dung_moi_truong()
    monkeypatch.setattr(settings, "MFA_MAX_ATTEMPTS", 2)
    login = mt.dang_nhap(EMAIL)
    uid = giai_token(login)["sub"]
    api = mt.api(login)
    secret = kiem(api.post("/auth/mfa/setup"), 201).json()["secret"]
    for _ in range(2):
        assert not hai_lop.xac_minh(uid, "invalid")
    code = ma_tai_buoc(secret, buoc_hien_tai())
    assert not hai_lop.xac_minh(uid, code)
    db.exec("UPDATE staff_mfa SET locked_until=now()-interval '1 second' WHERE user_id=:u", {"u": uid})
    session = kiem(api.post("/auth/mfa/verify", {"code": code}), 200).json()
    assert db.one("SELECT failed_attempts FROM staff_mfa WHERE user_id=:u", {"u": uid}) == {"failed_attempts": 0}
    stale = AuthUser(uid, "STAFF", "ADMIN", token_version=giai_token(login)["ver"])
    hai_lop.dat_lai(stale, uid)
    with pytest.raises(AppError) as err:
        hai_lop.thiet_lap(stale)
    assert err.value.code == "TOKEN_INVALID"
    kiem(mt.api(session["access_token"]).get("/me"), 401)
    kiem(mt.client.post("/auth/refresh", json={"refresh_token": session["refresh_token"]}), 401)
