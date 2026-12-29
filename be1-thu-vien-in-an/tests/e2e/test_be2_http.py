from types import SimpleNamespace

import httpx
import pytest

from app.chung.be2.http import Be2Http
from app.chung.phu_thuoc import ctx
from app.core.audit import gui_bu
from app.core.db import db
from app.dinh_danh.domain import du_lieu_ca_nhan as privacy
from app.seed import seed
from app.thu_vien.domain import danh_muc
from tests.e2e.ho_tro import dung_moi_truong, kiem

pytestmark = pytest.mark.db


def test_cs1_seed_va_co_so_cu():
    dung_moi_truong()
    cs1 = "11111111-1111-4111-8111-111111111101"
    assert db.one("SELECT id::text FROM campus WHERE code='CS1'")["id"] == cs1
    db.exec("TRUNCATE campus CASCADE")
    old = db.one("INSERT INTO campus(code,name,is_pilot) VALUES ('CS1','Old',true) RETURNING id")
    seed()
    assert db.one("SELECT id FROM campus WHERE code='CS1'") == old


def test_audit_danh_muc_mat_ket_noi_va_rollback():
    mt = dung_moi_truong()
    staff = SimpleNamespace(id=str(db.one("SELECT id FROM app_user LIMIT 1")["id"]))
    title = {"name": "Test outbox", "pub_year": 2026}
    with pytest.raises(RuntimeError), db.atomic():
        danh_muc.tao_dau_sach(staff, title, None)
        raise RuntimeError
    assert not db.one("SELECT id FROM title WHERE name='Test outbox'")
    assert not db.one("SELECT id FROM audit_outbox")
    mt.be2.down = True
    danh_muc.tao_dau_sach(staff, title, None)
    gui_bu()
    row = db.one("SELECT * FROM audit_outbox WHERE status='PENDING'")
    assert row["attempts"] == 1
    assert row["payload"]["after"]["pub_year"] == 2026
    assert row["payload"]["after"]["name"] == title["name"]
    mt.be2.down = False
    db.exec("UPDATE audit_outbox SET next_attempt_at=now()")
    gui_bu()
    assert mt.be2.audits[0]["action"] == "TITLE_CREATE"
    assert not db.one("SELECT id FROM audit_outbox")


@pytest.mark.parametrize("down", [True, False])
def test_export_va_an_danh_http(monkeypatch, down):
    mt = dung_moi_truong()
    user = mt.api(mt.dang_nhap("anh.nm22@truong.edu.vn"))
    admin = mt.api(mt.dang_nhap_nhan_su("quantri@truong.edu.vn"))
    uid = user.get("/me").json()["user"]["id"]
    aid = admin.get("/me").json()["user"]["id"]
    url = f"http://be2/internal/users/{uid}"
    calls = []

    def request(method, path, *, headers, json, timeout):
        assert headers["x-service-token"] == "service"
        calls.append((method, path, json))
        if down:
            raise httpx.ConnectError("offline")
        if method == "GET":
            return httpx.Response(
                200,
                json={
                    "userId": uid,
                    "payments": [{"amount": 123}],
                    "refunds": [],
                    "priceSnapshots": [],
                    "chatSessions": [],
                    "supportTickets": [],
                },
            )
        with db.engine.connect() as conn:
            assert db.one("SELECT status FROM app_user WHERE id=:id", {"id": uid}, conn)["status"] == "ANONYMIZED"
        return httpx.Response(200, json={"userId": uid})

    monkeypatch.setattr(ctx, "be2", Be2Http("http://be2", "service"))
    monkeypatch.setattr(httpx, "request", request)
    resp = user.get("/me/data-export")
    assert calls == [("GET", url + "/privacy-export", None)]
    if down:
        kiem(resp, 503)
        assert not db.one("SELECT id FROM data_request WHERE kind='EXPORT'")
    else:
        data = kiem(resp, 200).json()
        assert data["profile"]["id"] == uid
        assert data["be2"]["payments"] == [{"amount": 123}]
    rid = kiem(user.post("/me/data-requests", {"kind": "DELETE"}), 201).json()["id"]
    kiem(admin.post(f"/admin/data-requests/{rid}/process", {"approve": True}), 200)
    assert calls[-1] == ("POST", url + "/anonymize", {"actorId": aid, "reason": "UC-49 approved deletion"})
    if down:
        assert db.one("SELECT attempts FROM anonymize_outbox")["attempts"] == 1
        down = False
        db.exec("UPDATE anonymize_outbox SET next_attempt_at=now()")
        privacy.gui_an_danh()
        assert calls[-1] == calls[-2]
    assert not db.one("SELECT * FROM anonymize_outbox")


def test_an_danh_dinh_ky_va_rollback():
    mt = dung_moi_truong()
    uid = db.one(
        "UPDATE app_user SET status='LOCKED', inactive_since=now()-interval '100 years' WHERE student_code='22510423' RETURNING id"
    )["id"]
    with pytest.raises(RuntimeError), db.atomic():
        privacy.an_danh(uid)
        raise RuntimeError
    assert not db.one("SELECT * FROM anonymize_outbox")
    assert privacy.ap_thoi_han_luu()["accounts_anonymized"] == 1
    privacy.gui_an_danh()
    assert mt.be2.anonymized[str(uid)][0] is None
