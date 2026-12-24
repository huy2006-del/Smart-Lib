"""E2E test phần Người 5 (Gia Huy): xuất dữ liệu đủ, ẩn danh dọn hết + chuyển sách giữ + kiểm nghĩa vụ + thu hồi token + device token."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from app.core.config import settings
from app.core.db import db
from app.dinh_danh.domain import du_lieu_ca_nhan
from tests.e2e.ho_tro import dung_moi_truong, kiem, tai_file

pytestmark = pytest.mark.db


def test_xuat_du_lieu_ca_nhan_du_cac_nhom_va_khong_lo_storage_key() -> None:
    mt = dung_moi_truong()
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    t_tt = mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    sv, tt, nb = mt.api(t_sv), mt.api(t_tt), mt.noi_bo()
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    uid = sv.get("/me").json()["user"]["id"]

    # Tạo file in + báo giá + lệnh in + thanh toán + in thiếu + hoàn tiền + thông báo
    f = tai_file(mt, t_sv, 6, "DoAn.pdf")
    q = kiem(
        sv.post(
            "/print-jobs/quote",
            {"file_id": f["id"], "campus_id": cs1, "copies": 1, "paper_size": "A4", "color": "BW", "duplex": True},
        ),
        200,
    ).json()
    j = kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="n5-exp-1"), 201).json()
    kiem(sv.post("/print-jobs/release", {"printer_qr": "SLP1.CS1-T1-01"}, idem="n5-exp-2"), 200)
    kiem(
        nb.post(
            "/internal/print-jobs/events",
            {
                "events": [
                    {
                        "event_id": "n5-ev-exp",
                        "job_id": j["id"],
                        "printer_id": "prn-cs1-t1-01",
                        "event_type": "JAM",
                        "sheets": 2,
                        "occurred_at": datetime.now(UTC).isoformat(),
                    }
                ]
            },
        ),
        200,
    )
    kiem(tt.post(f"/admin/print-jobs/{j['id']}/refunds", {"reason": "Kẹt giấy"}), 201)
    db.exec(
        "INSERT INTO notification_log (user_id, kind, ref_id) VALUES (:u, 'DUE_3D', 'ref-1')",
        {"u": uid},
    )

    resp = kiem(sv.get("/me/data-export"), 200)
    body = resp.json()
    assert "storage_key" not in resp.text
    assert "pdf_storage_key" not in resp.text
    assert len(body["print_files"]) >= 1
    assert body["print_files"][0]["original_name"] == "DoAn.pdf"
    assert len(body["free_quotas"]) >= 1
    assert len(body["print_refunds"]) == 1
    assert len(body["notifications"]) == 1
    assert body["notifications"][0]["kind"] == "DUE_3D"


def test_an_danh_chan_khi_con_hold_failed_hoac_khoan_cho() -> None:
    mt = dung_moi_truong()
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    sv, qt = mt.api(t_sv), mt.api(t_qt)
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    uid = sv.get("/me").json()["user"]["id"]
    f = tai_file(mt, t_sv, 2, "a.pdf")
    q = kiem(
        sv.post(
            "/print-jobs/quote",
            {"file_id": f["id"], "campus_id": cs1, "copies": 1, "paper_size": "A4", "color": "COLOR", "duplex": False},
        ),
        200,
    ).json()
    j = kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="n5-blk-1"), 201).json()
    req = kiem(sv.post("/me/data-requests", {"kind": "DELETE"}), 201).json()

    # 1. HOLD_FAILED phải bị chặn
    db.exec("UPDATE print_job SET status = 'HOLD_FAILED', settlement = 'NONE' WHERE id = :id", {"id": j["id"]})
    assert (
        kiem(qt.post(f"/admin/data-requests/{req['id']}/process", {"approve": True}), 409).json()["code"]
        == "HAS_OBLIGATIONS"
    )

    # 2. COMPLETED nhưng settlement = 'PENDING' phải bị chặn
    db.exec("UPDATE print_job SET status = 'COMPLETED', settlement = 'PENDING' WHERE id = :id", {"id": j["id"]})
    assert (
        kiem(qt.post(f"/admin/data-requests/{req['id']}/process", {"approve": True}), 409).json()["code"]
        == "HAS_OBLIGATIONS"
    )

    # 3. Job DONE nhưng print_refund transfer_status = 'PENDING' phải bị chặn
    db.exec("UPDATE print_job SET settlement = 'DONE' WHERE id = :id", {"id": j["id"]})
    qt_id = qt.get("/me").json()["user"]["id"]
    db.exec(
        """INSERT INTO print_refund (job_id, user_id, amount, reason, has_error_log, requested_by, transfer_status)
           VALUES (:j, :u, 1000, 'lỗi', true, :q, 'PENDING')""",
        {"j": j["id"], "u": uid, "q": qt_id},
    )
    assert (
        kiem(qt.post(f"/admin/data-requests/{req['id']}/process", {"approve": True}), 409).json()["code"]
        == "HAS_OBLIGATIONS"
    )

    # 4. Refund DONE nhưng fine ils_sync = 'PENDING' phải bị chặn
    db.exec("UPDATE print_refund SET transfer_status = 'DONE' WHERE job_id = :j", {"j": j["id"]})
    db.exec(
        "INSERT INTO fine (user_id, fine_type, amount, status, ils_sync) VALUES (:u, 'ILS_BALANCE', 5000, 'PAID', 'PENDING')",
        {"u": uid},
    )
    assert (
        kiem(qt.post(f"/admin/data-requests/{req['id']}/process", {"approve": True}), 409).json()["code"]
        == "HAS_OBLIGATIONS"
    )


def test_an_danh_don_sach_bang_chuyen_sach_dat_truoc_va_thu_hoi_token() -> None:
    mt = dung_moi_truong()
    login_sv1 = kiem(mt.client.post("/auth/dev-login", json={"email": "anh.nm22@truong.edu.vn"}), 200).json()
    t_sv1, r_sv1 = login_sv1["access_token"], login_sv1["refresh_token"]
    t_sv2 = mt.dang_nhap("binh.tv23@truong.edu.vn")
    t_gv = mt.dang_nhap("lan.gv@truong.edu.vn")
    t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    sv1, sv2, gv, qt = mt.api(t_sv1), mt.api(t_sv2), mt.api(t_gv), mt.api(t_qt)
    for api in (sv1, sv2, gv):
        kiem(api.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)

    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    uid1 = sv1.get("/me").json()["user"]["id"]
    uid2 = sv2.get("/me").json()["user"]["id"]
    qt_id = qt.get("/me").json()["user"]["id"]

    # Đăng ký device token & tạo bản ghi ở mọi bảng liên kết với sv1
    dev = kiem(sv1.post("/me/devices", {"platform": "FCM", "token": "tok-sv1"}), 201).json()
    assert dev["active"] is True
    kiem(sv1.delete("/me/devices/tok-sv1"), 200)
    kiem(sv1.post("/me/devices", {"platform": "APNS", "token": "tok-sv1-apns"}), 201)

    # Gán quyền nhân sự tạm, phạt đã trả, sự cố, hoàn tiền đã xong
    db.exec("INSERT INTO staff_account (user_id, role) VALUES (:u, 'LIBRARIAN')", {"u": uid1})
    db.exec("INSERT INTO staff_campus_scope (user_id, campus_id) VALUES (:u, :c)", {"u": uid1, "c": cs1})
    db.exec("INSERT INTO fine (user_id, fine_type, amount, status) VALUES (:u, 'LOST', 10000, 'PAID')", {"u": uid1})
    inc = kiem(qt.post("/admin/incidents", {"scope": "CAMPUS", "campus_id": cs1, "reason": "Test"}), 201).json()
    db.exec(
        "INSERT INTO incident_usage (incident_id, user_id, sheets_used, original_value) VALUES (:i, :u, 3, 1500)",
        {"i": inc["id"], "u": uid1},
    )
    f = tai_file(mt, t_sv1, 2, "t.pdf")
    q = kiem(
        sv1.post(
            "/print-jobs/quote",
            {"file_id": f["id"], "campus_id": cs1, "copies": 1, "paper_size": "A4", "color": "BW", "duplex": False},
        ),
        200,
    ).json()
    j = kiem(sv1.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="n5-an-1"), 201).json()
    db.exec("UPDATE print_job SET status = 'COMPLETED', settlement = 'DONE' WHERE id = :id", {"id": j["id"]})
    db.exec(
        """INSERT INTO print_refund (job_id, user_id, amount, reason, has_error_log, requested_by, transfer_status)
           VALUES (:j, :u, 0, 'test', true, :q, 'DONE')""",
        {"j": j["id"], "u": uid1, "q": qt_id},
    )
    kiem(qt.post(f"/admin/incidents/{inc['id']}/end"), 201)

    # Đặt trước: gv mượn cuốn duy nhất 0100500100, sv1 đặt trước (#1), sv2 đặt trước (#2), gv trả -> giữ cho sv1 (READY)
    kiem(gv.post("/loans", {"barcode": "0100500100", "campus_id": cs1}, idem="n5-res-1"), 201)
    title_id = str(db.one("SELECT title_id FROM copy WHERE barcode = '0100500100'")["title_id"])  # type: ignore[index]
    r1 = kiem(sv1.post("/reservations", {"title_id": title_id, "pickup_campus_id": cs1}), 201).json()
    r2 = kiem(sv2.post("/reservations", {"title_id": title_id, "pickup_campus_id": cs1}), 201).json()
    kiem(gv.post("/returns", {"barcode": "0100500100", "campus_id": cs1}, idem="n5-res-2"), 201)
    assert db.one("SELECT status FROM reservation WHERE id = :id", {"id": r1["id"]})["status"] == "READY"  # type: ignore[index]

    # Duyệt xóa sv1
    req = kiem(sv1.post("/me/data-requests", {"kind": "DELETE", "reason": "Xóa tài khoản"}), 201).json()
    kiem(qt.post(f"/admin/data-requests/{req['id']}/process", {"approve": True}), 200)

    # 1. Đặt trước của sv1 bị hủy VÀ sách được chuyển sang sv2 (READY)
    assert db.one("SELECT status FROM reservation WHERE id = :id", {"id": r1["id"]})["status"] == "CANCELLED"  # type: ignore[index]
    res2 = db.one("SELECT status, copy_id FROM reservation WHERE id = :id", {"id": r2["id"]})
    assert res2 and res2["status"] == "READY" and res2["copy_id"] is not None
    assert db.one("SELECT status FROM copy WHERE barcode = '0100500100'")["status"] == "ON_HOLD"  # type: ignore[index]

    # 2. Dọn sạch user_id ở mọi bảng liên kết
    for table, col in (
        ("staff_account", "user_id"),
        ("staff_campus_scope", "user_id"),
        ("fine", "user_id"),
        ("consent_record", "user_id"),
        ("data_request", "user_id"),
        ("incident_usage", "user_id"),
        ("print_refund", "user_id"),
        ("device_token", "user_id"),
        ("free_quota", "user_id"),
        ("notification_log", "user_id"),
        ("card_mapping", "user_id"),
        ("print_job", "user_id"),
        ("print_quote", "user_id"),
        ("print_file", "owner_id"),
    ):
        cnt = db.one(f"SELECT count(*) AS n FROM {table} WHERE {col} = :u", {"u": uid1})
        assert cnt and cnt["n"] == 0, f"Bảng {table}.{col} còn sót dữ liệu của user đã ẩn danh"

    # Thống kê sự cố vẫn giữ nguyên sheets_used=5 (3 trực tiếp + 2 từ lệnh in sự cố) dù user_id đã NULL
    inc_rep = kiem(qt.get("/admin/incidents"), 200).json()
    assert inc_rep[0]["sheets_used"] == 5 and inc_rep[0]["lost_revenue"] == 1500

    # 3. Access token và refresh token cũ của sv1 bị thu hồi ngay lập tức
    assert kiem(sv1.get("/me"), 401).json()["code"] == "TOKEN_INVALID"
    assert kiem(mt.client.post("/auth/refresh", json={"refresh_token": r_sv1}), 401).json()["code"] == "TOKEN_INVALID"

    # 4. Nếu không còn người chờ kế tiếp: hủy sv2 (ẩn danh) trả sách về AVAILABLE
    du_lieu_ca_nhan.an_danh(uid2)
    assert db.one("SELECT status FROM copy WHERE barcode = '0100500100'")["status"] == "AVAILABLE"  # type: ignore[index]
