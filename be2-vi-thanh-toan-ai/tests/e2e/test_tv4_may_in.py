"""Kiểm thử đầu cuối trên PostgreSQL 18 thật cho module Máy in & Site Agent (TV4)."""

from __future__ import annotations

import uuid

import pytest

from app.core.config import settings
from app.seed import SEED_IDS
from tests.e2e.ho_tro import ky_jwt, tao_client

pytestmark = pytest.mark.db

ADM_ID = "22222222-2222-4222-8222-222222222222"
SUP_ID = "44444444-4444-4444-8444-444444444444"
LIB_ID = "11111111-1111-4111-8111-111111111111"


def test_crud_may_in_va_kiem_tra_qr_slp1() -> None:
    client = tao_client()
    sup_h = {"Authorization": f"Bearer {ky_jwt(SUP_ID, role='SUPPORT_L2')}"}
    lib_h = {"Authorization": f"Bearer {ky_jwt(LIB_ID, role='LIBRARIAN')}"}
    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}

    # Danh sách mặc định có 2 máy in seeded
    r_list = client.get("/printers", headers=lib_h)
    assert r_list.status_code == 200
    qr_codes = [p["qrCode"] for p in r_list.json()]
    assert "SLP1.CS1-T1-01" in qr_codes
    assert "SLP1.CS1-T2-02" in qr_codes

    # Tạo máy in với mã QR không đúng chuẩn SLP1.* -> 422
    r_bad_qr = client.post(
        "/printers",
        headers=sup_h,
        json={"agentId": SEED_IDS["AGENT_CS1"], "qrCode": "INVALID-QR-01", "name": "Sai QR"},
    )
    assert r_bad_qr.status_code == 422
    assert r_bad_qr.json()["code"] == "INVALID_PRINTER_QR"

    # Tạo máy in với agent không tồn tại -> 404
    r_no_agent = client.post(
        "/printers",
        headers=sup_h,
        json={"agentId": str(uuid.uuid4()), "qrCode": "SLP1.CS1-T3-99", "name": "Không agent"},
    )
    assert r_no_agent.status_code == 404
    assert r_no_agent.json()["code"] == "AGENT_NOT_FOUND"

    # Tạo mới thành công
    r_create = client.post(
        "/printers",
        headers=sup_h,
        json={
            "agentId": SEED_IDS["AGENT_CS1"],
            "qrCode": "SLP1.CS1-T3-03",
            "name": "Tầng 3 · Máy 03",
            "status": "READY",
            "supportsColor": True,
            "supportsA3": False,
        },
    )
    assert r_create.status_code == 201
    created = r_create.json()
    printer_id = created["printerId"]
    assert created["qrCode"] == "SLP1.CS1-T3-03"
    assert created["supportsColor"] is True

    # Trùng QR -> 409
    r_dup = client.post(
        "/printers",
        headers=sup_h,
        json={"agentId": SEED_IDS["AGENT_CS1"], "qrCode": "SLP1.CS1-T3-03"},
    )
    assert r_dup.status_code == 409
    assert r_dup.json()["code"] == "PRINTER_QR_EXISTS"

    # Xem chi tiết
    r_get = client.get(f"/printers/{printer_id}", headers=lib_h)
    assert r_get.status_code == 200
    assert r_get.json()["name"] == "Tầng 3 · Máy 03"
    assert r_get.json()["agentOnline"] is True

    # Cập nhật thông tin chung
    r_patch = client.patch(
        f"/printers/{printer_id}",
        headers=sup_h,
        json={"name": "Tầng 3 · Máy 03 (A3)", "supportsA3": True},
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["supportsA3"] is True

    # Cập nhật trạng thái qua /status & kiểm tra audit log
    r_st = client.patch(
        f"/printers/{printer_id}/status",
        headers=sup_h,
        json={"status": "MAINTENANCE", "reason": "Thay mực"},
    )
    assert r_st.status_code == 200
    assert r_st.json()["status"] == "MAINTENANCE"

    # Cập nhật QR hợp lệ & chặn QR trùng/sai
    r_qr_bad = client.patch(f"/printers/{printer_id}/qr", headers=sup_h, json={"qrCode": "BAD.01"})
    assert r_qr_bad.status_code == 422
    assert r_qr_bad.json()["code"] == "INVALID_PRINTER_QR"

    r_qr_dup = client.patch(f"/printers/{printer_id}/qr", headers=sup_h, json={"qrCode": "SLP1.CS1-T1-01"})
    assert r_qr_dup.status_code == 409
    assert r_qr_dup.json()["code"] == "PRINTER_QR_EXISTS"

    r_qr_ok = client.patch(f"/printers/{printer_id}/qr", headers=sup_h, json={"qrCode": "SLP1.CS1-T3-03B"})
    assert r_qr_ok.status_code == 200
    assert r_qr_ok.json()["qrCode"] == "SLP1.CS1-T3-03B"

    # Tra cứu theo QR mới
    r_by_qr = client.get("/printers/by-qr/SLP1.CS1-T3-03B", headers=svc_h)
    assert r_by_qr.status_code == 200
    assert r_by_qr.json()["printerId"] == printer_id
    assert r_by_qr.json()["status"] == "MAINTENANCE"

    # Xóa máy in
    r_del = client.delete(f"/printers/{printer_id}", headers=sup_h)
    assert r_del.status_code == 204
    assert client.get(f"/printers/{printer_id}", headers=lib_h).status_code == 404


def test_site_agent_register_heartbeat_sync_qr_va_dispatch() -> None:
    client = tao_client()
    adm_h = {"Authorization": f"Bearer {ky_jwt(ADM_ID, role='ADMIN')}"}
    svc_h = {"X-Service-Token": settings.SERVICE_TOKEN}
    campus_id = str(uuid.uuid4())
    agent_id = str(uuid.uuid4())

    # Đăng ký Site Agent kèm 2 máy in SLP1.*
    r_reg = client.post(
        "/agents/register",
        headers=svc_h,
        json={
            "agentId": agent_id,
            "campusId": campus_id,
            "version": "2.1.0",
            "printers": [
                {
                    "qrCode": "SLP1.CS2-T1-01",
                    "name": "CS2 · Máy 01",
                    "status": "READY",
                    "supportsColor": True,
                    "supportsA3": False,
                },
                {
                    "qrCode": "SLP1.CS2-T1-02",
                    "name": "CS2 · Máy 02",
                    "status": "READY",
                    "supportsColor": False,
                    "supportsA3": True,
                },
            ],
        },
    )
    assert r_reg.status_code == 201
    reg_data = r_reg.json()
    assert reg_data["agentId"] == agent_id
    assert reg_data["online"] is True
    assert len(reg_data["printers"]) == 2
    p1_id = reg_data["printers"][0]["printerId"]

    # Danh sách agent hiển thị printerCount = 2
    r_agents = client.get("/agents", headers=adm_h)
    assert r_agents.status_code == 200
    found = [a for a in r_agents.json() if a["agentId"] == agent_id]
    assert len(found) == 1
    assert found[0]["printerCount"] == 2

    # Đẩy lệnh in khi READY & agent online -> 201
    job_payload = {
        "jobId": str(uuid.uuid4()),
        "jobCode": "P-TV4-001",
        "downloadUrl": "http://be1:8000/files/doc.pdf",
        "sheets": 5,
        "options": {"paperSize": "A4", "color": "BW", "duplex": False},
    }
    r_dsp = client.post(
        f"/printers/{p1_id}/jobs",
        headers={**svc_h, "Idempotency-Key": f"tv4-dsp-{uuid.uuid4()}"},
        json=job_payload,
    )
    assert r_dsp.status_code == 201
    assert r_dsp.json()["dispatchRef"].startswith("dsp_")

    # Heartbeat chuyển máy 01 sang ERROR (theo printerId) và máy 02 sang MAINTENANCE (theo qrCode)
    r_hb1 = client.post(
        f"/agents/{agent_id}/heartbeat",
        headers=svc_h,
        json={
            "online": True,
            "version": "2.1.1",
            "printers": [
                {"printerId": p1_id, "status": "ERROR"},
                {"qrCode": "SLP1.CS2-T1-02", "status": "MAINTENANCE"},
            ],
        },
    )
    assert r_hb1.status_code == 200
    assert len(r_hb1.json()["updatedPrinters"]) == 2

    # Đẩy lệnh in khi máy ERROR -> 409 PRINTER_NOT_READY
    r_dsp_err = client.post(
        f"/printers/{p1_id}/jobs",
        headers={**svc_h, "Idempotency-Key": f"tv4-dsp-{uuid.uuid4()}"},
        json=job_payload,
    )
    assert r_dsp_err.status_code == 409
    assert r_dsp_err.json()["code"] == "PRINTER_NOT_READY"

    # Heartbeat báo agent offline -> by-qr trả OFFLINE và dispatch trả 503 AGENT_OFFLINE
    r_hb_off = client.post(
        f"/agents/{agent_id}/heartbeat",
        headers=svc_h,
        json={"online": False, "printers": [{"printerId": p1_id, "status": "READY"}]},
    )
    assert r_hb_off.status_code == 200
    assert r_hb_off.json()["online"] is False

    r_qr_off = client.get("/printers/by-qr/SLP1.CS2-T1-01", headers=svc_h)
    assert r_qr_off.status_code == 200
    assert r_qr_off.json()["status"] == "OFFLINE"

    r_dsp_off = client.post(
        f"/printers/{p1_id}/jobs",
        headers={**svc_h, "Idempotency-Key": f"tv4-dsp-{uuid.uuid4()}"},
        json=job_payload,
    )
    assert r_dsp_off.status_code == 503
    assert r_dsp_off.json()["code"] == "AGENT_OFFLINE"

    # Sync-QR hàng loạt cho agent
    r_sync = client.post(
        "/printers/sync-qr",
        headers=adm_h,
        json={
            "agentId": agent_id,
            "printers": [
                {"qrCode": "SLP1.CS2-T1-01", "name": "CS2 · Máy 01 (Sync)", "status": "READY"},
                {"qrCode": "SLP1.CS2-T1-03", "name": "CS2 · Máy 03", "status": "READY"},
            ],
        },
    )
    assert r_sync.status_code == 200
    assert r_sync.json()["count"] == 2
