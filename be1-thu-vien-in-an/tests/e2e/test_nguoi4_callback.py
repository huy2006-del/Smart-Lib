import pytest

from app.core.config import settings
from app.core.db import db
from tests.e2e.ho_tro import dung_moi_truong, kiem, tai_file


@pytest.mark.db
def test_callback_that_bai_den_muon_khong_huy_lenh_da_tra_tien():
    mt = dung_moi_truong()
    token = mt.dang_nhap("anh.nm22@truong.edu.vn")
    sv, nb = mt.api(token), mt.noi_bo()
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    f = tai_file(mt, token, 5)
    cs = db.one("SELECT id FROM campus WHERE code = 'CS1'")
    body = {
        "file_id": f["id"],
        "campus_id": str(cs["id"]),
        "copies": 1,
        "paper_size": "A4",
        "color": "COLOR",
        "duplex": False,
    }
    q = kiem(sv.post("/print-jobs/quote", body), 200).json()
    j = kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="n4-callback"), 201).json()
    url = f"/internal/payments/print-jobs/{j['id']}"
    ref = j["payment"]["payment_ref"]

    kiem(nb.post(f"{url}/succeeded", {"payment_ref": ref, "amount": j["amount_held"]}), 200)
    r = kiem(nb.post(f"{url}/failed", {"payment_ref": ref}), 200).json()

    assert r["status"] == "HELD"
    assert not mt.be2.refunds
