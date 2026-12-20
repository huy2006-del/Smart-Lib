import pytest
from fastapi import Depends
from sqlmodel import Session

from app.core.config import settings
from app.core.db import engine
from app.core.dong_y import kiem_tra_dong_y, yeu_cau_dong_y
from tests.e2e.ho_tro import dung_moi_truong, kiem


@pytest.mark.db
def test_dong_y_theo_phien_ban(monkeypatch):
    mt = dung_moi_truong()

    @mt.client.app.get("/kiem-dong-y", dependencies=[Depends(yeu_cau_dong_y)])
    def protected():
        return True

    api = mt.api(mt.dang_nhap("anh.nm22@truong.edu.vn"))

    def bi_chan():
        assert kiem(api.get("/kiem-dong-y"), 403).json()["code"] == "CONSENT_REQUIRED"
        assert not api.get("/me").json()["can_print"]

    data = {"consent_version": settings.CONSENT_VERSION}
    bi_chan()
    kiem(api.post("/me/consents", data), 201)
    kiem(api.get("/kiem-dong-y"), 200)
    with Session(engine) as session:
        kiem_tra_dong_y(session, api.get("/me").json()["user"]["id"])
    kiem(api.post("/me/consents/withdraw"), 200)
    bi_chan()
    kiem(api.post("/me/consents", data), 201)
    monkeypatch.setattr(settings, "CONSENT_VERSION", "next")
    bi_chan()
