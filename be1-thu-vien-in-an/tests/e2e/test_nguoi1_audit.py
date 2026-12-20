import json
from unittest.mock import Mock

import pytest

from app.chung.be2.http import Be2Http
from app.chung.phu_thuoc import ctx
from app.core.audit import ghi_audit, gui_bu
from app.core.config import settings
from app.core.db import db
from tests.e2e.ho_tro import dung_moi_truong

pytestmark = pytest.mark.db


def test_gui_bu_va_that_bai(monkeypatch):
    dung_moi_truong()
    monkeypatch.setattr(settings, "AUDIT_MAX_ATTEMPTS", 2)
    client = Be2Http("http://unused.invalid", "unused")
    send = Mock(side_effect=RuntimeError("sensitive"))
    monkeypatch.setattr(client, "_call", send)
    monkeypatch.setattr(ctx, "be2", client)

    def queue():
        ghi_audit(
            actorId="u",
            targetType="USER",
            targetId="u",
            action="MFA_SETUP",
            after={"token": "sensitive", "password": "sensitive", "code": "sensitive", "secret": "sensitive"},
        )

    def retry():
        db.exec("UPDATE audit_outbox SET next_attempt_at=now()")
        gui_bu()

    queue()
    gui_bu()
    r = db.one("SELECT *,next_attempt_at>now() AS delayed FROM audit_outbox")
    assert r["attempts"] == 1 and r["status"] == "PENDING" and r["delayed"]
    assert "sensitive" not in json.dumps(r["payload"])
    gui_bu()
    assert send.call_count == 1
    send.side_effect = None
    retry()
    assert send.call_args_list[0] == send.call_args_list[1]
    assert not db.one("SELECT * FROM audit_outbox")
    send.side_effect = RuntimeError()
    queue()
    gui_bu()
    retry()
    retry()
    assert db.one("SELECT status,attempts FROM audit_outbox") == {"status": "FAILED", "attempts": 2}


def test_rollback_va_dang_nhap():
    mt = dung_moi_truong()
    with pytest.raises(RuntimeError), db.atomic():
        ghi_audit(actorId=None, action="MFA_SETUP", targetType="USER", targetId="u")
        raise RuntimeError
    mt.dang_nhap("anh.nm22@truong.edu.vn")
    assert not db.one("SELECT * FROM audit_outbox")
    mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    gui_bu()
    assert {a["action"] for a in mt.be2.audits} == {"STAFF_LOGIN", "MFA_SETUP", "MFA_VERIFIED"}
