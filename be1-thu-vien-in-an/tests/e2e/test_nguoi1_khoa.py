import pytest

from app.core.bao_mat import giai_token
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError
from app.dinh_danh.domain import hai_lop, totp
from tests.e2e.ho_tro import dung_moi_truong


@pytest.mark.db
def test_chuyen_khoa_chi_khi_dung_ma(monkeypatch):
    mt = dung_moi_truong()
    uid = giai_token(mt.dang_nhap("quantri@truong.edu.vn"))["sub"]
    secret = totp.tao_bi_mat()
    old = totp.ma_hoa(totp.khoa_ma_hoa("mfa:" + settings.JWT_SECRET), secret)
    db.exec("INSERT INTO staff_mfa(user_id,secret_enc) VALUES(:u,:s)", {"u": uid, "s": old})

    def enc():
        return db.one("SELECT secret_enc FROM staff_mfa WHERE user_id=:u", {"u": uid})["secret_enc"]

    code = totp.ma_tai_buoc(secret, totp.buoc_hien_tai())
    monkeypatch.setattr(settings, "MFA_LEGACY_KEY_FALLBACK", False)
    with pytest.raises(AppError):
        hai_lop.xac_minh(uid, code)
    monkeypatch.setattr(settings, "MFA_LEGACY_KEY_FALLBACK", True)
    assert not hai_lop.xac_minh(uid, "invalid")
    assert enc() == old
    assert hai_lop.xac_minh(uid, code)
    assert totp.giai_ma(totp.khoa_ma_hoa(settings.MFA_ENC_KEY), enc()) == secret
