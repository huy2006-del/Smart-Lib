import pytest

from app.core.config import settings
from tests.e2e.ho_tro import dung_moi_truong, kiem


@pytest.mark.db
def test_chua_dong_y_thi_khong_gui_va_khong_nha_lenh():
    mt = dung_moi_truong()
    sv = mt.api(mt.dang_nhap("anh.nm22@truong.edu.vn"))
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    kiem(sv.post("/me/consents/withdraw"), 200)
    khong_co = "00000000-0000-0000-0000-000000000000"
    for url, body in (
        ("/print-jobs", {"quote_id": khong_co}),
        ("/print-jobs/release", {"printer_qr": "SLP1.CS1-T1-01"}),
        (f"/print-jobs/{khong_co}/retry-hold", None),
    ):
        r = kiem(sv.post(url, body, idem=f"n4-{url}"[:60]), 403)
        assert r.json()["code"] == "CONSENT_REQUIRED"
