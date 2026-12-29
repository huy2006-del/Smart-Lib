"""Kiểm thử chấp nhận Tuần 2 P1 (AT-04 -> AT-09) trên PostgreSQL 18 thật (TV5)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.chung.be1_client import be1_client
from app.chung.phe_duyet_registry import clear_approval_handlers, register_approval_handler
from app.cong_thanh_toan.api.hoan_tien_routes import dang_ky_handlers_hoan_tien
from app.cong_thanh_toan.api.thanh_toan_routes import _crc16_ccitt
from app.core.config import settings
from app.core.db import db
from app.seed import SEED_IDS
from tests.e2e.ho_tro import ky_jwt, tao_client

pytestmark = pytest.mark.db

LIB_ID = "11111111-1111-4111-8111-111111111111"
ADM_ID = "22222222-2222-4222-8222-222222222222"
ACC_ID = "55555555-5555-4555-8555-555555555555"
SUP_ID = "44444444-4444-4444-8444-444444444444"
STU_ID = "33333333-3333-4333-8333-333333333333"


def _sample_rule(unit_price: int = 550) -> dict[str, Any]:
    return {
        "readerGroup": "STUDENT",
        "paperSize": "A4",
        "color": False,
        "sides": 1,
        "unitPrice": unit_price,
    }


def test_at04_pricing_crud_gist_overlap_va_snapshot() -> None:
    """AT-04: CRUD bảng giá, chống chồng ngày GIST 409, quote lưu snapshot, chặn xóa bảng đang dùng."""
    client = tao_client()
    adm_h = {"Authorization": f"Bearer {ky_jwt(ADM_ID, role='ADMIN')}"}
    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}

    # 1. GET /prices/tables trả bảng giá seeded v1.0-default
    r_list = client.get("/prices/tables")
    assert r_list.status_code == 200
    tables = r_list.json()
    assert len(tables) >= 1
    v1 = next(t for t in tables if t["version"] == "v1.0-default")
    v1_id = v1["id"]
    assert len(v1["rules"]) == 24

    now = datetime.now(UTC)
    t_cut = (now + timedelta(days=30)).replace(microsecond=0)
    t_end = (now + timedelta(days=60)).replace(microsecond=0)
    t_next_end = (now + timedelta(days=90)).replace(microsecond=0)

    # 2. Tạo bảng giá chồng lên v1.0-default (đang open-ended) -> 409 PRICE_TABLE_OVERLAP
    r_overlap = client.post(
        "/prices/tables",
        headers=adm_h,
        json={
            "version": "v1.1-overlap",
            "validFrom": t_cut.isoformat(),
            "validTo": t_end.isoformat(),
            "rules": [_sample_rule(600)],
        },
    )
    assert r_overlap.status_code == 409
    assert r_overlap.json()["code"] == "PRICE_TABLE_OVERLAP"

    # 3. Khoảng thời gian không hợp lệ (validTo <= validFrom) -> 422 INVALID_TIME_RANGE
    r_bad_range = client.post(
        "/prices/tables",
        headers=adm_h,
        json={
            "version": "v-bad-range",
            "validFrom": t_end.isoformat(),
            "validTo": t_cut.isoformat(),
            "rules": [_sample_rule(500)],
        },
    )
    assert r_bad_range.status_code == 422
    assert r_bad_range.json()["code"] == "INVALID_TIME_RANGE"

    # 4. Đóng v1.0-default tại t_cut qua PATCH /prices/tables/{id}
    r_close = client.patch(
        f"/prices/tables/{v1_id}",
        headers=adm_h,
        json={"validTo": t_cut.isoformat()},
    )
    assert r_close.status_code == 200
    assert r_close.json()["validTo"] is not None

    # 5. Tạo bảng giá liền kề [t_cut, t_end) không chồng -> 201
    r_v2 = client.post(
        "/prices/tables",
        headers=adm_h,
        json={
            "version": "v2.0-adjacent",
            "validFrom": t_cut.isoformat(),
            "validTo": t_end.isoformat(),
            "rules": [_sample_rule(700)],
        },
    )
    assert r_v2.status_code == 201
    v2_id = r_v2.json()["id"]
    assert r_v2.json()["version"] == "v2.0-adjacent"

    # 6. Trùng version dù không chồng ngày -> 409 PRICE_TABLE_VERSION_EXISTS
    r_dup_ver = client.post(
        "/prices/tables",
        headers=adm_h,
        json={
            "version": "v2.0-adjacent",
            "validFrom": t_end.isoformat(),
            "validTo": t_next_end.isoformat(),
            "rules": [_sample_rule(750)],
        },
    )
    assert r_dup_ver.status_code == 409
    assert r_dup_ver.json()["code"] == "PRICE_TABLE_VERSION_EXISTS"

    # 7. POST /prices/quote lưu bản ghi thật trong bảng price_snapshot
    r_quote = client.post(
        "/prices/quote",
        headers=svc_h,
        json={
            "userId": STU_ID,
            "userGroup": "STUDENT",
            "paperSize": "A4",
            "color": "BW",
            "duplex": False,
            "freeSheets": 2,
            "paidSheets": 10,
        },
    )
    assert r_quote.status_code == 200
    q_data = r_quote.json()
    assert q_data["unitPrice"] == 500
    assert q_data["billableSheets"] == 8
    assert q_data["total"] == 4000
    snap = db.one(
        "SELECT id::text AS id, amount, billable_sheets FROM price_snapshot WHERE id = CAST(:id AS uuid)",
        {"id": q_data["priceSnapshotId"]},
    )
    assert snap is not None
    assert int(snap["amount"]) == 4000
    assert int(snap["billable_sheets"]) == 8

    # 8. Xóa bảng giá chưa sử dụng (v2) -> 204
    r_del_v2 = client.delete(f"/prices/tables/{v2_id}", headers=adm_h)
    assert r_del_v2.status_code == 204
    assert client.get(f"/prices/tables/{v2_id}").status_code == 404

    # 9. Xóa bảng giá đã được tham chiếu bởi price_snapshot (v1) -> 409 PRICE_TABLE_IN_USE
    r_del_v1 = client.delete(f"/prices/tables/{v1_id}", headers=adm_h)
    assert r_del_v1.status_code == 409
    assert r_del_v1.json()["code"] == "PRICE_TABLE_IN_USE"


def test_at05_payment_momo_vietqr_retry_va_wallet_disabled() -> None:
    """AT-05: Thanh toán MoMo/VietQR EMVCo, chuyển trạng thái + sổ cái PAYMENT_IN, retry UC-15, khóa ví PER_JOB."""
    client = tao_client()
    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}
    stu_h = {"Authorization": f"Bearer {ky_jwt(STU_ID, role=None, grp='STUDENT')}"}

    # 1. Tạo thanh toán MOMO
    job_id = str(uuid.uuid4())
    r_momo = client.post(
        "/payments",
        headers={**svc_h, "Idempotency-Key": f"at05-momo-{uuid.uuid4()}"},
        json={
            "userId": STU_ID,
            "refType": "PRINT_JOB",
            "refId": job_id,
            "amount": 12000,
            "description": "In tài liệu A4",
            "provider": "MOMO",
        },
    )
    assert r_momo.status_code == 201
    momo_data = r_momo.json()
    momo_ref = momo_data["paymentRef"]
    assert "momo.vn" in momo_data["payUrl"]
    assert momo_data["qrContent"].startswith("000201010212")

    # 2. Tạo thanh toán VIETQR và kiểm tra EMVCo CRC16
    fine_id = str(uuid.uuid4())
    r_vqr = client.post(
        "/payments",
        headers={**svc_h, "Idempotency-Key": f"at05-vqr-{uuid.uuid4()}"},
        json={
            "userId": STU_ID,
            "refType": "FINE",
            "refId": fine_id,
            "amount": 25000,
            "description": "Phat tre han",
            "provider": "VIETQR",
        },
    )
    assert r_vqr.status_code == 201
    vqr_data = r_vqr.json()
    vqr_ref = vqr_data["paymentRef"]
    qr_str = vqr_data["qrContent"]
    assert "img.vietqr.io" in vqr_data["payUrl"]
    assert qr_str.startswith("000201010212")
    assert qr_str[-4:] == _crc16_ccitt(qr_str[:-4].encode("utf-8"))

    # 3. GET /payments/{ref}
    r_get = client.get(f"/payments/{momo_ref}", headers=svc_h)
    assert r_get.status_code == 200
    assert r_get.json()["status"] == "PENDING"
    assert r_get.json()["amount"] == 12000

    # 4. Retry khi đang PENDING còn hạn -> 409 PAYMENT_STILL_PENDING
    r_retry_pending = client.post(
        f"/payments/{momo_ref}/retry",
        headers={**stu_h, "Idempotency-Key": f"at05-retry-pend-{uuid.uuid4()}"},
        json={"provider": "VIETQR"},
    )
    assert r_retry_pending.status_code == 409
    assert r_retry_pending.json()["code"] == "PAYMENT_STILL_PENDING"

    # 5. Chuyển sang FAILED rồi retry -> 201 tạo paymentRef mới
    r_fail = client.post(
        f"/payments/{momo_ref}/status",
        headers=svc_h,
        json={"status": "FAILED", "providerRef": "momo_fail_01"},
    )
    assert r_fail.status_code == 200
    assert r_fail.json()["status"] == "FAILED"

    r_retry_ok = client.post(
        f"/payments/{momo_ref}/retry",
        headers={**stu_h, "Idempotency-Key": f"at05-retry-ok-{uuid.uuid4()}"},
        json={"provider": "VIETQR"},
    )
    assert r_retry_ok.status_code == 201
    new_ref = r_retry_ok.json()["paymentRef"]
    assert new_ref != momo_ref
    assert r_retry_ok.json()["previousPaymentRef"] == momo_ref
    assert r_retry_ok.json()["provider"] == "VIETQR"

    # 6. Chuyển giao dịch mới sang SUCCESS -> ghi ledger_entry PAYMENT_IN
    r_succ = client.post(
        f"/payments/{new_ref}/status",
        headers=svc_h,
        json={"status": "SUCCESS", "providerRef": "vietqr_ok_01"},
    )
    assert r_succ.status_code == 200
    assert r_succ.json()["status"] == "SUCCESS"

    ledger_row = db.one(
        """SELECT amount, entry_type
           FROM ledger_entry
           WHERE payment_id = CAST(:pid AS uuid) AND entry_type = 'PAYMENT_IN'""",
        {"pid": new_ref},
    )
    assert ledger_row is not None
    assert int(ledger_row["amount"]) == 12000

    # 7. Retry trên giao dịch đã SUCCESS -> 409 PAYMENT_ALREADY_PAID
    r_retry_paid = client.post(
        f"/payments/{new_ref}/retry",
        headers={**svc_h, "Idempotency-Key": f"at05-retry-paid-{uuid.uuid4()}"},
        json={},
    )
    assert r_retry_paid.status_code == 409
    assert r_retry_paid.json()["code"] == "PAYMENT_ALREADY_PAID"

    # 8. Retry trên giao dịch EXPIRED -> 201 thành công
    r_exp = client.post(f"/payments/{vqr_ref}/status", headers=svc_h, json={"status": "EXPIRED"})
    assert r_exp.status_code == 200
    r_retry_exp = client.post(
        f"/payments/{vqr_ref}/retry",
        headers={**svc_h, "Idempotency-Key": f"at05-retry-exp-{uuid.uuid4()}"},
        json={"provider": "MOMO"},
    )
    assert r_retry_exp.status_code == 201
    assert r_retry_exp.json()["provider"] == "MOMO"

    # 9. Các endpoint ví bị khóa 403 WALLET_DISABLED ở chế độ PER_JOB
    for path in (
        "/wallet/holds",
        "/wallet/holds/hold-001/capture",
        "/wallet/holds/hold-001/release",
        "/wallet/charges",
    ):
        rw = client.post(path, headers=svc_h)
        assert rw.status_code == 403
        assert rw.json()["code"] == "WALLET_DISABLED"


def test_at06_idempotency_replay_va_key_reused(monkeypatch: pytest.MonkeyPatch) -> None:
    """AT-06: Replay trả Idempotent-Replayed: true + body giống hệt; đổi payload trả 422 IDEMPOTENCY_KEY_REUSED."""
    client = tao_client()
    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}
    lib_h = {"Authorization": f"Bearer {ky_jwt(LIB_ID, role='LIBRARIAN')}"}

    monkeypatch.setattr(
        be1_client,
        "check_print_job_refund",
        lambda *a, **kw: {"ok": True, "reasons": [], "requires_admin": False},
    )
    monkeypatch.setattr(
        be1_client,
        "record_print_job_refund",
        lambda *a, **kw: {"ok": True},
    )

    # 1. POST /payments
    k_pay = f"at06-pay-{uuid.uuid4()}"
    pay_body = {
        "userId": STU_ID,
        "refType": "PRINT_JOB",
        "refId": str(uuid.uuid4()),
        "amount": 20000,
        "description": "Idem test",
    }
    p1 = client.post("/payments", headers={**svc_h, "Idempotency-Key": k_pay}, json=pay_body)
    assert p1.status_code == 201
    p2 = client.post("/payments", headers={**svc_h, "Idempotency-Key": k_pay}, json=pay_body)
    assert p2.status_code == 201
    assert p2.headers.get("Idempotent-Replayed") == "true"
    assert p2.json() == p1.json()
    p_diff = client.post(
        "/payments",
        headers={**svc_h, "Idempotency-Key": k_pay},
        json={**pay_body, "amount": 21000},
    )
    assert p_diff.status_code == 422
    assert p_diff.json()["code"] == "IDEMPOTENCY_KEY_REUSED"

    pay_ref = p1.json()["paymentRef"]

    # 2. POST /payments/{ref}/retry (đánh dấu FAILED trước)
    assert client.post(f"/payments/{pay_ref}/status", headers=svc_h, json={"status": "FAILED"}).status_code == 200
    k_retry = f"at06-retry-{uuid.uuid4()}"
    rt1 = client.post(
        f"/payments/{pay_ref}/retry",
        headers={**svc_h, "Idempotency-Key": k_retry},
        json={"provider": "MOMO"},
    )
    assert rt1.status_code == 201
    rt2 = client.post(
        f"/payments/{pay_ref}/retry",
        headers={**svc_h, "Idempotency-Key": k_retry},
        json={"provider": "MOMO"},
    )
    assert rt2.status_code == 201
    assert rt2.headers.get("Idempotent-Replayed") == "true"
    assert rt2.json() == rt1.json()
    rt_diff = client.post(
        f"/payments/{pay_ref}/retry",
        headers={**svc_h, "Idempotency-Key": k_retry},
        json={"provider": "VIETQR"},
    )
    assert rt_diff.status_code == 422
    assert rt_diff.json()["code"] == "IDEMPOTENCY_KEY_REUSED"

    # 3. POST /payments/{ref}/refunds
    k_iref = f"at06-iref-{uuid.uuid4()}"
    iref_body = {"amount": 5000, "reason": "Hoàn nội bộ"}
    ir1 = client.post(
        f"/payments/{pay_ref}/refunds",
        headers={**svc_h, "Idempotency-Key": k_iref},
        json=iref_body,
    )
    assert ir1.status_code == 201
    ir2 = client.post(
        f"/payments/{pay_ref}/refunds",
        headers={**svc_h, "Idempotency-Key": k_iref},
        json=iref_body,
    )
    assert ir2.status_code == 201
    assert ir2.headers.get("Idempotent-Replayed") == "true"
    assert ir2.json() == ir1.json()
    ir_diff = client.post(
        f"/payments/{pay_ref}/refunds",
        headers={**svc_h, "Idempotency-Key": k_iref},
        json={"amount": 6000, "reason": "Đổi số tiền"},
    )
    assert ir_diff.status_code == 422
    assert ir_diff.json()["code"] == "IDEMPOTENCY_KEY_REUSED"

    # 4. POST /refunds (hoàn thủ công)
    k_mref = f"at06-mref-{uuid.uuid4()}"
    mref_body = {"paymentRef": pay_ref, "amount": 5000, "reason": "Hoàn thủ công kẹt giấy"}
    mr1 = client.post("/refunds", headers={**lib_h, "Idempotency-Key": k_mref}, json=mref_body)
    assert mr1.status_code == 201
    mr2 = client.post("/refunds", headers={**lib_h, "Idempotency-Key": k_mref}, json=mref_body)
    assert mr2.status_code == 201
    assert mr2.headers.get("Idempotent-Replayed") == "true"
    assert mr2.json() == mr1.json()
    mr_diff = client.post(
        "/refunds",
        headers={**lib_h, "Idempotency-Key": k_mref},
        json={**mref_body, "amount": 4000},
    )
    assert mr_diff.status_code == 422
    assert mr_diff.json()["code"] == "IDEMPOTENCY_KEY_REUSED"

    # 5. POST /printers/{id}/jobs
    k_job = f"at06-job-{uuid.uuid4()}"
    job_body = {
        "jobId": str(uuid.uuid4()),
        "jobCode": "P-IDEM-01",
        "downloadUrl": "http://be1:8000/files/idem.pdf",
        "sheets": 3,
        "options": {"paperSize": "A4", "color": "BW", "duplex": False},
    }
    j1 = client.post(
        f"/printers/{SEED_IDS['PRINTER_1']}/jobs",
        headers={**svc_h, "Idempotency-Key": k_job},
        json=job_body,
    )
    assert j1.status_code == 201
    j2 = client.post(
        f"/printers/{SEED_IDS['PRINTER_1']}/jobs",
        headers={**svc_h, "Idempotency-Key": k_job},
        json=job_body,
    )
    assert j2.status_code == 201
    assert j2.headers.get("Idempotent-Replayed") == "true"
    assert j2.json() == j1.json()
    j_diff = client.post(
        f"/printers/{SEED_IDS['PRINTER_1']}/jobs",
        headers={**svc_h, "Idempotency-Key": k_job},
        json={**job_body, "sheets": 9},
    )
    assert j_diff.status_code == 422
    assert j_diff.json()["code"] == "IDEMPOTENCY_KEY_REUSED"


def test_at07_manual_refund_limits_approval_callback_va_self_refund(monkeypatch: pytest.MonkeyPatch) -> None:
    """AT-07: CRUD /refund-limits, hoàn tiền trong/vượt hạn mức, không log lỗi, callback phê duyệt, tự hoàn 403."""
    client = tao_client()
    dang_ky_handlers_hoan_tien()

    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}
    adm_h = {"Authorization": f"Bearer {ky_jwt(ADM_ID, role='ADMIN')}"}
    acc_h = {"Authorization": f"Bearer {ky_jwt(ACC_ID, role='ACCOUNTANT')}"}
    lib_h = {"Authorization": f"Bearer {ky_jwt(LIB_ID, role='LIBRARIAN')}"}

    check_state: dict[str, Any] = {"ok": True, "reasons": [], "requires_admin": False}
    recorded_refunds: list[dict[str, Any]] = []

    def _mock_check(
        job_id: str,
        requested_by: str,
        amount: int | None = None,
        request_id: str | None = None,
    ) -> dict[str, Any]:
        return dict(check_state)

    def _mock_record(job_id: str, **kwargs: Any) -> dict[str, Any]:
        recorded_refunds.append({"job_id": job_id, **kwargs})
        return {"ok": True}

    monkeypatch.setattr(be1_client, "check_print_job_refund", _mock_check)
    monkeypatch.setattr(be1_client, "record_print_job_refund", _mock_record)

    # 1. CRUD /refund-limits & validation 422 INVALID_REFUND_LIMIT
    r_bad_lim = client.post(
        "/refund-limits",
        headers=adm_h,
        json={"staffId": LIB_ID, "perAction": 50000, "perDay": 20000},
    )
    assert r_bad_lim.status_code == 422
    assert r_bad_lim.json()["code"] == "INVALID_REFUND_LIMIT"

    past_valid_from = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    r_lim = client.post(
        "/refund-limits",
        headers=adm_h,
        json={"staffId": LIB_ID, "perAction": 20000, "perDay": 30000, "validFrom": past_valid_from},
    )
    assert r_lim.status_code == 201
    lim_id = r_lim.json()["id"]

    r_list_lim = client.get(f"/refund-limits?staffId={LIB_ID}", headers=acc_h)
    assert r_list_lim.status_code == 200
    assert any(it["id"] == lim_id for it in r_list_lim.json())

    r_patch_bad = client.patch(f"/refund-limits/{lim_id}", headers=adm_h, json={"perDay": 10000})
    assert r_patch_bad.status_code == 422
    assert r_patch_bad.json()["code"] == "INVALID_REFUND_LIMIT"

    r_patch_ok = client.patch(f"/refund-limits/{lim_id}", headers=adm_h, json={"perAction": 20000, "perDay": 25000})
    assert r_patch_ok.status_code == 200
    assert r_patch_ok.json()["perDay"] == 25000

    def _tao_payment(user_id: str, amount: int) -> tuple[str, str]:
        job_id = str(uuid.uuid4())
        r = client.post(
            "/payments",
            headers={**svc_h, "Idempotency-Key": f"at07-pay-{uuid.uuid4()}"},
            json={
                "userId": user_id,
                "refType": "PRINT_JOB",
                "refId": job_id,
                "amount": amount,
                "description": "In A4",
            },
        )
        assert r.status_code == 201
        return r.json()["paymentRef"], job_id

    # 2. Hoàn trong hạn mức (15_000 <= 20_000, tổng ngày 15_000 <= 25_000) -> tự động COMPLETED + REFUND_OUT
    pay1, job1 = _tao_payment(STU_ID, 40000)
    r_ok = client.post(
        "/refunds",
        headers={**lib_h, "Idempotency-Key": f"at07-ref-ok-{uuid.uuid4()}"},
        json={"paymentRef": pay1, "amount": 15000, "reason": "Kẹt giấy có log lỗi"},
    )
    assert r_ok.status_code == 201
    assert r_ok.json()["status"] == "COMPLETED"
    assert r_ok.json()["requiresApproval"] is False
    assert len(recorded_refunds) == 1
    assert recorded_refunds[0]["job_id"] == job1

    l1 = db.one(
        "SELECT amount, entry_type FROM ledger_entry WHERE refund_id = CAST(:rid AS uuid)",
        {"rid": r_ok.json()["refundRef"]},
    )
    assert l1 is not None
    assert int(l1["amount"]) == -15000
    assert l1["entry_type"] == "REFUND_OUT"

    # 3. Hoàn vượt hạn mức mỗi lần (25_000 > 20_000) -> PENDING + REFUND_OVER_LIMIT -> ADMIN duyệt tự hoàn tất
    pay2, job2 = _tao_payment(STU_ID, 30000)
    r_over_act = client.post(
        "/refunds",
        headers={**lib_h, "Idempotency-Key": f"at07-ref-oa-{uuid.uuid4()}"},
        json={"paymentRef": pay2, "amount": 25000, "reason": "Vượt hạn mức lần"},
    )
    assert r_over_act.status_code == 201
    d_oa = r_over_act.json()
    assert d_oa["status"] == "PENDING"
    assert d_oa["requiresApproval"] is True
    assert d_oa["actionType"] == "REFUND_OVER_LIMIT"
    assert d_oa["approvalId"] is not None

    r_dec_oa = client.post(
        f"/approvals/{d_oa['approvalId']}/decision",
        headers=adm_h,
        json={"decision": "APPROVED", "note": "Admin duyệt vượt hạn mức"},
    )
    assert r_dec_oa.status_code == 200
    assert r_dec_oa.json()["status"] == "APPROVED"
    assert r_dec_oa.json()["executionStatus"] == "SUCCEEDED"

    ref2_row = db.one("SELECT status FROM refund WHERE id = CAST(:id AS uuid)", {"id": d_oa["refundRef"]})
    assert ref2_row is not None and ref2_row["status"] == "COMPLETED"
    l2 = db.one("SELECT amount FROM ledger_entry WHERE refund_id = CAST(:id AS uuid)", {"id": d_oa["refundRef"]})
    assert l2 is not None and int(l2["amount"]) == -25000
    assert any(rec["job_id"] == job2 and rec["approved_by"] == ADM_ID for rec in recorded_refunds)

    # 4. Hoàn vượt hạn mức ngày (đã hoàn 15_000 hôm nay + 15_000 = 30_000 > 25_000) -> ACCOUNTANT duyệt
    pay3, job3 = _tao_payment(STU_ID, 20000)
    r_over_day = client.post(
        "/refunds",
        headers={**lib_h, "Idempotency-Key": f"at07-ref-od-{uuid.uuid4()}"},
        json={"paymentRef": pay3, "amount": 15000, "reason": "Vượt hạn mức ngày"},
    )
    assert r_over_day.status_code == 201
    d_od = r_over_day.json()
    assert d_od["status"] == "PENDING"
    assert d_od["actionType"] == "REFUND_OVER_LIMIT"

    r_dec_od = client.post(
        f"/approvals/{d_od['approvalId']}/decision",
        headers=acc_h,
        json={"decision": "APPROVED", "note": "Kế toán duyệt"},
    )
    assert r_dec_od.status_code == 200
    assert r_dec_od.json()["executionStatus"] == "SUCCEEDED"
    assert any(rec["job_id"] == job3 and rec["approved_by"] == ACC_ID for rec in recorded_refunds)

    # 5. Hoàn không có error log (requires_admin=True) trong hạn mức -> REFUND_NO_ERROR_LOG
    check_state["requires_admin"] = True
    pay4, _ = _tao_payment(STU_ID, 10000)
    r_no_log = client.post(
        "/refunds",
        headers={**lib_h, "Idempotency-Key": f"at07-ref-nl-{uuid.uuid4()}"},
        json={"paymentRef": pay4, "amount": 5000, "reason": "Không có log lỗi máy in"},
    )
    assert r_no_log.status_code == 201
    assert r_no_log.json()["status"] == "PENDING"
    assert r_no_log.json()["actionType"] == "REFUND_NO_ERROR_LOG"
    check_state["requires_admin"] = False

    # 6. Tự hoàn tiền cho chính mình -> 403 SELF_REFUND_FORBIDDEN + ghi audit SELF_REFUND_ATTEMPT
    pay_self, _ = _tao_payment(LIB_ID, 10000)
    r_self = client.post(
        "/refunds",
        headers={**lib_h, "Idempotency-Key": f"at07-ref-self-{uuid.uuid4()}"},
        json={"paymentRef": pay_self, "amount": 5000, "reason": "Thử tự hoàn"},
    )
    assert r_self.status_code == 403
    assert r_self.json()["code"] == "SELF_REFUND_FORBIDDEN"
    audit_self = db.one(
        "SELECT id FROM audit_log WHERE action = 'SELF_REFUND_ATTEMPT' AND staff_id = CAST(:sid AS uuid)",
        {"sid": LIB_ID},
    )
    assert audit_self is not None

    # 7. Hoàn lũy kế vượt số tiền giao dịch -> 422 REFUND_EXCEEDS_PAYMENT
    r_exceed = client.post(
        "/refunds",
        headers={**lib_h, "Idempotency-Key": f"at07-ref-exc-{uuid.uuid4()}"},
        json={"paymentRef": pay1, "amount": 30000, "reason": "Vượt phần còn lại 25000"},
    )
    assert r_exceed.status_code == 422
    assert r_exceed.json()["code"] == "REFUND_EXCEEDS_PAYMENT"


def test_at08_approval_retry_execution_va_alerts() -> None:
    """AT-08: Cấm tự duyệt, retry-execution RBAC/409/service-token, và cảnh báo bất thường UC-48."""
    client = tao_client()
    clear_approval_handlers()
    dang_ky_handlers_hoan_tien()

    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}
    adm_h = {"Authorization": f"Bearer {ky_jwt(ADM_ID, role='ADMIN')}"}
    acc_h = {"Authorization": f"Bearer {ky_jwt(ACC_ID, role='ACCOUNTANT')}"}
    lib_h = {"Authorization": f"Bearer {ky_jwt(LIB_ID, role='LIBRARIAN')}"}

    # 1. Cấm tự duyệt -> 403 SELF_APPROVAL_FORBIDDEN + ghi SELF_APPROVAL_ATTEMPT
    r_prop_adm = client.post(
        "/approvals",
        headers=adm_h,
        json={
            "actionType": "WAIVE_FINE",
            "targetRef": f"fine:{uuid.uuid4()}",
            "reason": "Thử tự duyệt miễn phạt",
            "amount": 50000,
        },
    )
    assert r_prop_adm.status_code == 201
    r_self_dec = client.post(
        f"/approvals/{r_prop_adm.json()['id']}/decision",
        headers=adm_h,
        json={"decision": "APPROVED"},
    )
    assert r_self_dec.status_code == 403
    assert r_self_dec.json()["code"] == "SELF_APPROVAL_FORBIDDEN"

    # 2. retry-execution: lỗi lần đầu -> ACCOUNTANT bị cấm -> X-Service-Token retry OK -> 409 ALREADY_EXECUTED
    attempts = {"count": 0}

    def _flaky_waive(ap: dict[str, Any], rev: str, rid: str | None) -> None:
        attempts["count"] += 1
        if attempts["count"] == 1:
            raise RuntimeError("Mất kết nối BE1 tạm thời")

    register_approval_handler("WAIVE_FINE", _flaky_waive)
    try:
        r_waive = client.post(
            "/approvals",
            headers=lib_h,
            json={
                "actionType": "WAIVE_FINE",
                "targetRef": f"fine:{uuid.uuid4()}",
                "reason": "Miễn phạt sinh viên hoàn cảnh khó khăn",
                "amount": 30000,
            },
        )
        assert r_waive.status_code == 201
        waive_id = r_waive.json()["id"]

        r_dec_fail = client.post(
            f"/approvals/{waive_id}/decision",
            headers=adm_h,
            json={"decision": "APPROVED"},
        )
        assert r_dec_fail.status_code == 200
        assert r_dec_fail.json()["status"] == "APPROVED"
        assert r_dec_fail.json()["executionStatus"] == "FAILED"

        # ACCOUNTANT không có quyền retry WAIVE_FINE -> 403 FORBIDDEN
        r_acc_retry = client.post(f"/approvals/{waive_id}/retry-execution", headers=acc_h)
        assert r_acc_retry.status_code == 403
        assert r_acc_retry.json()["code"] == "FORBIDDEN"

        # X-Service-Token được phép retry và thành công
        r_svc_retry = client.post(f"/approvals/{waive_id}/retry-execution", headers=svc_h)
        assert r_svc_retry.status_code == 200
        assert r_svc_retry.json()["executionStatus"] == "SUCCEEDED"

        # Retry lại sau khi đã SUCCEEDED -> 409 ALREADY_EXECUTED
        r_retry_again = client.post(f"/approvals/{waive_id}/retry-execution", headers=adm_h)
        assert r_retry_again.status_code == 409
        assert r_retry_again.json()["code"] == "ALREADY_EXECUTED"
    finally:
        clear_approval_handlers()
        dang_ky_handlers_hoan_tien()

    # 3. Tạo điều kiện AGENT_OFFLINE và PRINTER_ERROR rồi kiểm tra GET /audit-logs/alerts + bộ lọc
    r_hb = client.post(
        f"/agents/{SEED_IDS['AGENT_CS1']}/heartbeat",
        headers=svc_h,
        json={
            "online": False,
            "printers": [{"printerId": SEED_IDS["PRINTER_1"], "status": "ERROR"}],
        },
    )
    assert r_hb.status_code == 200

    r_alerts = client.get("/audit-logs/alerts", headers=adm_h)
    assert r_alerts.status_code == 200
    types = {it["type"] for it in r_alerts.json()["items"]}
    assert "SELF_APPROVAL_ATTEMPT" in types
    assert "AGENT_OFFLINE" in types
    assert "PRINTER_ERROR" in types

    # Lọc theo severity=HIGH (loại PRINTER_ERROR vốn là MEDIUM)
    r_high = client.get("/audit-logs/alerts?severity=HIGH", headers=adm_h)
    assert r_high.status_code == 200
    assert all(it["severity"] == "HIGH" for it in r_high.json()["items"])
    assert "PRINTER_ERROR" not in {it["type"] for it in r_high.json()["items"]}

    # Lọc theo alertType=PRINTER_ERROR
    r_prn_alert = client.get("/audit-logs/alerts?alertType=PRINTER_ERROR", headers=adm_h)
    assert r_prn_alert.status_code == 200
    assert r_prn_alert.json()["total"] >= 1
    assert all(it["type"] == "PRINTER_ERROR" for it in r_prn_alert.json()["items"])


def test_at09_mfa_rbac_site_agent_va_qr_slp1() -> None:
    """AT-09: Nhân sự thiếu 2FA -> 401 MFA_REQUIRED, sai vai trò -> 403 FORBIDDEN, Site Agent & QR SLP1.*."""
    client = tao_client()
    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}
    no_mfa_h = {"Authorization": f"Bearer {ky_jwt(ADM_ID, role='ADMIN', mfa=False)}"}
    lib_h = {"Authorization": f"Bearer {ky_jwt(LIB_ID, role='LIBRARIAN')}"}
    sup_h = {"Authorization": f"Bearer {ky_jwt(SUP_ID, role='SUPPORT_L2')}"}
    stu_h = {"Authorization": f"Bearer {ky_jwt(STU_ID, role=None, grp='STUDENT')}"}

    # 1. Nhân sự chưa bật MFA -> 401 MFA_REQUIRED
    for method, path in (
        ("GET", "/printers"),
        ("GET", "/approvals"),
        ("GET", "/refund-limits"),
        ("GET", "/audit-logs/alerts"),
    ):
        r = client.request(method, path, headers=no_mfa_h)
        assert r.status_code == 401
        assert r.json()["code"] == "MFA_REQUIRED"

    # 2. Sai vai trò -> 403 FORBIDDEN
    r_forb_lib = client.get("/audit-logs/alerts", headers=lib_h)
    assert r_forb_lib.status_code == 403
    assert r_forb_lib.json()["code"] == "FORBIDDEN"

    r_forb_stu = client.get("/printers", headers=stu_h)
    assert r_forb_stu.status_code == 403
    assert r_forb_stu.json()["code"] == "FORBIDDEN"

    # 3. Đăng ký Site Agent mới + máy in SLP1.*
    campus_id = str(uuid.uuid4())
    r_reg = client.post(
        "/agents/register",
        headers=sup_h,
        json={
            "campusId": campus_id,
            "version": "1.5.0",
            "printers": [
                {"qrCode": "SLP1.AT09-01", "name": "AT09 Máy 1", "status": "READY"},
            ],
        },
    )
    assert r_reg.status_code == 201
    agent_id = r_reg.json()["agentId"]
    printer_id = r_reg.json()["printers"][0]["printerId"]

    r_agents = client.get("/agents", headers=lib_h)
    assert r_agents.status_code == 200
    assert any(a["agentId"] == agent_id for a in r_agents.json())

    # 4. Heartbeat cập nhật lần lượt READY / OFFLINE / ERROR / MAINTENANCE và online=False
    for st in ("MAINTENANCE", "ERROR", "OFFLINE", "READY"):
        r_hb = client.post(
            f"/agents/{agent_id}/heartbeat",
            headers=svc_h,
            json={"online": True, "printers": [{"printerId": printer_id, "status": st}]},
        )
        assert r_hb.status_code == 200
        assert r_hb.json()["updatedPrinters"][0]["status"] == st

    r_hb_off = client.post(
        f"/agents/{agent_id}/heartbeat",
        headers=svc_h,
        json={"online": False, "printers": [{"printerId": printer_id, "status": "READY"}]},
    )
    assert r_hb_off.status_code == 200
    r_qr = client.get("/printers/by-qr/SLP1.AT09-01", headers=svc_h)
    assert r_qr.status_code == 200
    assert r_qr.json()["status"] == "OFFLINE"

    # 5. sync-qr & PATCH /printers/{id}/qr chặn mã không có tiền tố SLP1.
    r_bad_sync = client.post(
        "/printers/sync-qr",
        headers=sup_h,
        json={"agentId": agent_id, "printers": [{"qrCode": "NO_PREFIX_01"}]},
    )
    assert r_bad_sync.status_code == 422
    assert r_bad_sync.json()["code"] == "INVALID_PRINTER_QR"

    r_ok_sync = client.post(
        "/printers/sync-qr",
        headers=sup_h,
        json={"agentId": agent_id, "printers": [{"qrCode": "SLP1.AT09-02", "name": "AT09 Máy 2"}]},
    )
    assert r_ok_sync.status_code == 200
    assert r_ok_sync.json()["count"] == 1

    r_bad_qr = client.patch(f"/printers/{printer_id}/qr", headers=sup_h, json={"qrCode": "WRONG.01"})
    assert r_bad_qr.status_code == 422
    assert r_bad_qr.json()["code"] == "INVALID_PRINTER_QR"

    r_ok_qr = client.patch(f"/printers/{printer_id}/qr", headers=sup_h, json={"qrCode": "SLP1.AT09-01R"})
    assert r_ok_qr.status_code == 200
    assert r_ok_qr.json()["qrCode"] == "SLP1.AT09-01R"
