import pytest
from fastapi import Request

from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.db import db
from app.core.loi import AppError
from tests.e2e.ho_tro import dung_moi_truong, kiem

pytestmark = pytest.mark.db


def test_idem_hash_va_phuc_hoi():
    mt = dung_moi_truong()
    calls = []

    @mt.client.app.post("/demo/{id}")
    def demo(id: str, req: Request, key: IdemKey = None):
        def run():
            calls.append(id)
            return {"count": len(calls)}

        return chay_mot_lan(req, "u", key, run)

    api = mt.api()
    data = {"a": 1, "b": [2]}
    kiem(api.post("/demo/1", data, idem="key"), 200)
    r = kiem(api.post("/demo/1", {"b": [2], "a": 1}, idem="key"), 200)
    assert r.headers["Idempotent-Replayed"] == "true" and r.json() == {"count": 1}
    for path, body in [("/demo/2", data), ("/demo/1", {"a": 2})]:
        assert kiem(api.post(path, body, idem="key"), 422).json()["code"] == "IDEMPOTENCY_KEY_REUSED"
    db.exec("UPDATE idempotency_record SET status='IN_PROGRESS'")
    kiem(api.post("/demo/1", data, idem="key"), 409)
    db.exec("UPDATE idempotency_record SET created_at=now()-interval '1 day'")
    assert api.post("/demo/1", data, idem="key").json() == {"count": 2}


def test_rollback_ca_nghiep_vu_va_key():
    dung_moi_truong()

    def run():
        with db.tx() as c:
            db.exec("INSERT INTO campus(code,name) VALUES('TEST','Rollback')", c=c)
        raise AppError(409, "CONFLICT", "Lỗi nghiệp vụ")

    req = Request({"type": "http", "method": "POST", "path": "/demo", "headers": [], "query_string": b""})
    with pytest.raises(AppError):
        chay_mot_lan(req, "u", "key", run)
    assert not db.one("SELECT * FROM campus WHERE code='TEST'")
    assert not db.one("SELECT * FROM idempotency_record")
