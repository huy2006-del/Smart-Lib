"""Kiểm thử đầu cuối trên PostgreSQL 18 thật cho toàn bộ phần TV1 & hợp đồng nền BE 1 <-> BE 2."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy.exc import DBAPIError

from app.chung.phe_duyet_registry import clear_approval_handlers, register_approval_handler
from app.core.config import settings
from app.core.db import db
from tests.e2e.ho_tro import ky_jwt, tao_client

pytestmark = pytest.mark.db

LIB_ID = "11111111-1111-4111-8111-111111111111"
ADM_ID = "22222222-2222-4222-8222-222222222222"
STU_ID = "33333333-3333-4333-8333-333333333333"


def test_luong_tv1_audit_phe_duyet_va_append_only() -> None:
    client = tao_client()
    clear_approval_handlers()
    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}
    adm_h = {"Authorization": f"Bearer {ky_jwt(ADM_ID, role='ADMIN')}"}
    lib_h = {"Authorization": f"Bearer {ky_jwt(LIB_ID, role='LIBRARIAN')}"}

    r_ready = client.get("/health/ready")
    assert r_ready.status_code == 200
    assert r_ready.json()["status"] == "ready"

    idem = f"outbox-{uuid.uuid4()}"
    ev = {"actorId": LIB_ID, "action": "STAFF_LOGIN", "targetType": "USER", "targetId": LIB_ID, "ip": "10.0.0.1"}
    r1 = client.post("/audit-logs", json=ev, headers={**svc_h, "Idempotency-Key": idem})
    assert r1.status_code == 201
    r2 = client.post("/audit-logs", json=ev, headers={**svc_h, "Idempotency-Key": idem})
    assert r2.status_code == 200
    assert r2.headers.get("Idempotent-Replayed") == "true"
    assert r2.json()["id"] == r1.json()["id"]

    with pytest.raises(DBAPIError):
        db.exec("UPDATE audit_log SET action = 'TAMPERED' WHERE id = CAST(:id AS uuid)", {"id": r1.json()["id"]})
    with pytest.raises(DBAPIError):
        db.exec("DELETE FROM audit_log WHERE id = CAST(:id AS uuid)", {"id": r1.json()["id"]})

    callback_called: list[str] = []
    register_approval_handler("REFUND_NO_ERROR_LOG", lambda ap, rev, rid: callback_called.append(ap["id"]))

    p_adm = client.post(
        "/approvals",
        json={
            "actionType": "REFUND_OVER_LIMIT",
            "targetRef": f"print_job:{uuid.uuid4()}",
            "reason": "Thử tự duyệt",
            "amount": 50000,
        },
        headers=adm_h,
    )
    assert p_adm.status_code == 201

    self_dec = client.post(
        f"/approvals/{p_adm.json()['id']}/decision",
        json={"decision": "APPROVED"},
        headers=adm_h,
    )
    assert self_dec.status_code == 403
    assert self_dec.json()["code"] == "SELF_APPROVAL_FORBIDDEN"

    alerts = client.get("/audit-logs/alerts", headers=adm_h)
    assert alerts.status_code == 200
    assert any(a["type"] == "SELF_APPROVAL_ATTEMPT" for a in alerts.json()["items"])

    p_lib = client.post(
        "/approvals",
        json={
            "actionType": "REFUND_NO_ERROR_LOG",
            "targetRef": f"print_job:{uuid.uuid4()}",
            "reason": "Kẹt giấy không log",
            "amount": 20000,
        },
        headers=lib_h,
    )
    assert p_lib.status_code == 201
    dec_ok = client.post(
        f"/approvals/{p_lib.json()['id']}/decision",
        json={"decision": "APPROVED", "note": "Đồng ý"},
        headers=adm_h,
    )
    assert dec_ok.status_code == 200
    assert dec_ok.json()["status"] == "APPROVED"
    assert dec_ok.json()["executionStatus"] == "SUCCEEDED"
    assert callback_called == [p_lib.json()["id"]]
    clear_approval_handlers()


def test_hop_dong_be1_gia_thanh_toan_hoan_tien_may_in_va_job06() -> None:
    client = tao_client()
    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}
    adm_h = {"Authorization": f"Bearer {ky_jwt(ADM_ID, role='ADMIN')}"}
    stu_h = {"Authorization": f"Bearer {ky_jwt(STU_ID, role=None, grp='STUDENT')}"}

    q = client.post(
        "/prices/quote",
        headers=svc_h,
        json={
            "userId": STU_ID,
            "userGroup": "STUDENT",
            "paperSize": "A4",
            "color": "BW",
            "duplex": False,
            "freeSheets": 3,
            "paidSheets": 6,
        },
    )
    assert q.status_code == 200
    assert q.json()["unitPrice"] == 500
    data = q.json()
    assert data.get("total", data.get("amount")) == 3000

    idem_pay = f"pay-{uuid.uuid4()}"
    pay_body = {
        "userId": STU_ID,
        "refType": "PRINT_JOB",
        "refId": str(uuid.uuid4()),
        "amount": 3000,
        "description": "In 6 tờ A4",
    }
    p1 = client.post("/payments", headers={**svc_h, "Idempotency-Key": idem_pay}, json=pay_body)
    assert p1.status_code == 201
    p2 = client.post("/payments", headers={**svc_h, "Idempotency-Key": idem_pay}, json=pay_body)
    assert p2.status_code == 201
    assert p2.headers.get("Idempotent-Replayed") == "true"
    assert p2.json()["paymentRef"] == p1.json()["paymentRef"]

    ref = client.post(
        f"/payments/{p1.json()['paymentRef']}/refunds",
        headers={**svc_h, "Idempotency-Key": f"ref-{uuid.uuid4()}"},
        json={"amount": 3000, "reason": "Kẹt giấy"},
    )
    assert ref.status_code == 201
    with pytest.raises(DBAPIError):
        db.exec("DELETE FROM ledger_entry")

    prn = client.get("/printers/by-qr/SLP1.CS1-T1-01", headers=svc_h)
    assert prn.status_code == 200
    assert prn.json()["supportsColor"] is True

    dsp = client.post(
        f"/printers/{prn.json()['printerId']}/jobs",
        headers={**svc_h, "Idempotency-Key": f"dsp-{uuid.uuid4()}"},
        json={
            "jobId": str(uuid.uuid4()),
            "jobCode": "P-TEST01",
            "downloadUrl": "http://be1:8000/dev-storage/a.pdf",
            "sheets": 6,
            "options": {"paperSize": "A4", "color": "BW", "duplex": False},
        },
    )
    assert dsp.status_code == 201
    assert dsp.json()["dispatchRef"].startswith("dsp_")

    msg = client.post("/assistant/messages", headers=stu_h, json={"question": "Nội quy in?"})
    assert msg.status_code == 201

    exp = client.get(f"/internal/users/{STU_ID}/privacy-export", headers=svc_h)
    assert exp.status_code == 200
    assert len(exp.json()["payments"]) == 1
    assert len(exp.json()["chatSessions"]) == 1

    anon = client.post(
        f"/internal/users/{STU_ID}/anonymize",
        headers=svc_h,
        json={"actorId": ADM_ID, "reason": "Test UC-49"},
    )
    assert anon.status_code == 200
    assert anon.json()["ledgerPreserved"] is True
    assert anon.json()["unlinkedPayments"] == 1

    j06 = client.post("/internal/jobs/retention/run", headers=adm_h)
    assert j06.status_code == 200
    assert "deletedAuditLogs" in j06.json()
