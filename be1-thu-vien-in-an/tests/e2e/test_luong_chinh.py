"""Kịch bản đầu cuối chạy theo thứ tự trong file (các bước dùng chung dữ liệu của bước trước).
Chuyển từ test/luong-chinh.e2e.spec.ts của bản NestJS, giữ nguyên các mã lỗi và con số."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.core.audit import gui_bu
from app.core.config import settings
from app.core.db import db
from app.dinh_danh.domain import du_lieu_ca_nhan
from app.in_an.domain import hoan_tien, lenh_in
from app.thu_vien.domain import nhac_han
from tests.e2e.ho_tro import MoiTruong, dung_moi_truong, kiem, pdf, tai_file

pytestmark = pytest.mark.db

QR_MAY = "SLP1.CS1-T1-01"
QR_MAY_DEN_TRANG = "SLP1.CS1-T2-02"
S: dict[str, Any] = {}  # trạng thái dùng chung giữa các bước


def luc(giay: float = 0) -> str:
    return (datetime.now(UTC) + timedelta(seconds=giay)).isoformat()


def mot(sql: str, p: dict[str, Any] | None = None) -> dict[str, Any]:
    r = db.one(sql, p)
    assert r is not None
    return r


@pytest.fixture(scope="module")
def mt() -> MoiTruong:
    m = dung_moi_truong()
    S["sv"] = m.dang_nhap("anh.nm22@truong.edu.vn")
    S["sv2"] = m.dang_nhap("binh.tv23@truong.edu.vn")
    kiem(m.api(S["sv2"]).post("/me/consents", json={"consent_version": "2026-09"}), 201)
    S["thu_thu"] = m.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    S["quan_tri"] = m.dang_nhap_nhan_su("quantri@truong.edu.vn")
    S["ke_toan"] = m.dang_nhap_nhan_su("ketoan@truong.edu.vn")
    S["cs1"] = str(mot("SELECT id FROM campus WHERE code = 'CS1'")["id"])
    S["cs2"] = str(mot("SELECT id FROM campus WHERE code = 'CS2'")["id"])
    return m


# ===================== 01 Định danh và phân quyền =====================


def test_chua_dong_y_thi_khong_muon(mt: MoiTruong) -> None:
    sv, cs1 = mt.api(S["sv"]), S["cs1"]
    me = kiem(sv.get("/me"), 200).json()
    assert me["can_borrow"] is False
    assert "CONSENT_REQUIRED" in me["borrow_block_reasons"]
    assert me["consent_required"] is True
    m = kiem(sv.post("/loans", {"barcode": "0100500000", "campus_id": cs1}, idem="k-chua-dong-y"), 403)
    assert m.json()["code"] == "CONSENT_REQUIRED"
    kiem(sv.post("/me/consents", {"consent_version": "2026-09"}), 201)
    me2 = sv.get("/me").json()
    assert me2["consent_required"] is False
    assert me2["can_borrow"] is True


def test_nhan_su_chua_qua_2fa(mt: MoiTruong) -> None:
    r = kiem(mt.client.post("/auth/dev-login", json={"email": "thuthu.cs1@truong.edu.vn"}), 200).json()
    assert r["mfa_required"] is True
    assert r["mfa_enrolled"] is True
    t = mt.api(r["access_token"])
    assert kiem(t.get("/admin/readers?q=anh"), 401).json()["code"] == "MFA_REQUIRED"
    v = t.post("/auth/mfa/verify", {"code": "000000"})
    assert v.status_code in (200, 401)
    if v.status_code == 401:
        assert v.json()["code"] == "MFA_INVALID"
    kiem(t.post("/auth/mfa/setup"), 409)  # đã kích hoạt thì không tạo lại bí mật
    rf = kiem(mt.client.post("/auth/refresh", json={"refresh_token": r["refresh_token"]}), 200).json()
    kiem(mt.api(rf["access_token"]).get("/admin/readers?q=anh"), 401)
    kiem(mt.api(S["sv"]).post("/auth/mfa/setup"), 403)  # sinh viên không cần 2FA


def test_quan_tri_dat_lai_2fa(mt: MoiTruong) -> None:
    id = str(mot("SELECT id FROM app_user WHERE email = 'ketoan@truong.edu.vn'")["id"])
    kiem(mt.api(S["thu_thu"]).delete(f"/admin/staff/{id}/mfa"), 403)
    kiem(mt.api(S["quan_tri"]).delete(f"/admin/staff/{id}/mfa"), 200)
    gui_bu()
    assert any(a["action"] == "MFA_RESET" and a["targetId"] == id for a in mt.be2.audits)


def test_chua_dang_nhap_401_sinh_vien_403(mt: MoiTruong) -> None:
    kiem(mt.client.get("/me"), 401)
    kiem(mt.api(S["sv"]).get("/admin/readers?q=anh"), 403)
    kiem(mt.api(S["thu_thu"]).get("/admin/readers?q=anh"), 200)


def test_ke_toan_xem_lenh_in_khong_thao_tac_quay(mt: MoiTruong) -> None:
    mt.quen_totp("ketoan@truong.edu.vn")  # 2FA vừa bị đặt lại: thiết lập lại từ đầu
    S["ke_toan"] = mt.dang_nhap_nhan_su("ketoan@truong.edu.vn")
    kt = mt.api(S["ke_toan"])
    kiem(kt.get(f"/admin/print-jobs?campus_id={S['cs2']}"), 200)
    kiem(kt.post("/counter/returns", {"barcode": "0100500000", "campus_id": S["cs1"]}), 403)


def test_thu_thu_khong_thao_tac_co_so_khac(mt: MoiTruong) -> None:
    kiem(
        mt.api(S["thu_thu"]).post(
            "/counter/loans", {"reader": "23510001", "barcode": "0100500200", "campus_id": S["cs2"]}
        ),
        403,
    )


def test_refresh_token(mt: MoiTruong) -> None:
    r = mt.client.post("/auth/dev-login", json={"email": "anh.nm22@truong.edu.vn"}).json()
    r2 = kiem(mt.client.post("/auth/refresh", json={"refresh_token": r["refresh_token"]}), 200).json()
    assert r2["access_token"]
    kiem(mt.client.post("/auth/refresh", json={"refresh_token": r["access_token"]}), 401)


# ===================== 02 Thư viện =====================


def test_tra_cuu_sach(mt: MoiTruong) -> None:
    r = kiem(mt.api(S["sv"]).get(f"/titles?q=học máy&campus_id={S['cs1']}"), 200).json()
    assert r["items"][0]["name"] == "Học máy cơ bản"
    assert r["items"][0]["available_copies"] == 2


def test_tu_muon_ngoai_mang_bi_chan(mt: MoiTruong) -> None:
    db.exec("""UPDATE campus SET self_service_networks = '["10.20.0.0/16"]' WHERE id = :id""", {"id": S["cs1"]})
    r = kiem(
        mt.api(S["sv"]).post(
            "/loans", {"barcode": "0100500000", "campus_id": S["cs1"]}, idem="k-ngoai-mang", ip="113.161.1.1"
        ),
        403,
    )
    assert r.json()["code"] == "OUTSIDE_LIBRARY_NETWORK"
    db.exec("UPDATE campus SET self_service_networks = '[]' WHERE id = :id", {"id": S["cs1"]})


def test_moi_co_so_mot_dai_wifi(mt: MoiTruong) -> None:
    cs1, cs2 = S["cs1"], S["cs2"]
    qt, sv = mt.api(S["quan_tri"]), mt.api(S["sv"])
    kiem(mt.api(S["thu_thu"]).put(f"/admin/campuses/{cs1}/networks", {"cidrs": ["10.20.0.0/16"]}), 403)
    kiem(qt.put(f"/admin/campuses/{cs1}/networks", {"cidrs": ["10.20.0.300/16"]}), 400)
    r = kiem(qt.put(f"/admin/campuses/{cs1}/networks", {"cidrs": ["10.20.0.0/16"]}), 200).json()
    assert r["self_service_networks"] == ["10.20.0.0/16"]
    trung = kiem(qt.put(f"/admin/campuses/{cs2}/networks", {"cidrs": ["10.20.5.0/24"]}), 409)
    assert trung.json()["code"] == "NETWORK_OVERLAP"
    kiem(qt.put(f"/admin/campuses/{cs2}/networks", {"cidrs": ["10.30.0.0/16"]}), 200)

    tai1 = kiem(sv.get("/campuses/current", ip="10.20.7.8"), 200).json()
    assert tai1["in_library_network"] is True
    assert tai1["campus"]["id"] == cs1 and tai1["campus"]["code"] == "CS1"
    assert kiem(sv.get("/campuses/current", ip="10.30.1.1"), 200).json()["campus"]["id"] == cs2
    assert kiem(sv.get("/campuses/current", ip="113.161.1.1"), 200).json() == {
        "in_library_network": False,
        "campus": None,
    }
    r403 = kiem(sv.post("/loans", {"barcode": "0100500000"}, idem="k-ngoai-mang-2", ip="113.161.1.1"), 403)
    assert r403.json()["code"] == "OUTSIDE_LIBRARY_NETWORK"


def test_tu_muon_tu_dien_co_so_va_chong_trung(mt: MoiTruong) -> None:
    sv = mt.api(S["sv"])
    r1 = kiem(sv.post("/loans", {"barcode": "0100500000"}, idem="k-muon-1", ip="10.20.7.8"), 201)
    r2 = kiem(sv.post("/loans", {"barcode": "0100500000"}, idem="k-muon-1", ip="10.20.7.8"), 201)
    assert r1.json()["loan"]["borrow_campus_id"] == S["cs1"]
    kiem(mt.api(S["quan_tri"]).put(f"/admin/campuses/{S['cs1']}/networks", {"cidrs": []}), 200)
    kiem(mt.api(S["quan_tri"]).put(f"/admin/campuses/{S['cs2']}/networks", {"cidrs": []}), 200)
    thieu = kiem(mt.api(S["sv2"]).post("/loans", {"barcode": "0100500001"}, idem="k-thieu-coso"), 400)
    assert thieu.json()["code"] == "CAMPUS_REQUIRED"
    assert r2.headers["idempotent-replayed"] == "true"
    assert r2.json()["loan"]["id"] == r1.json()["loan"]["id"]
    S["loan_id"] = r1.json()["loan"]["id"]
    assert mot("SELECT count(*) AS n FROM loan WHERE copy_id = :c", {"c": r1.json()["loan"]["copy_id"]})["n"] == 1


def test_thieu_idempotency_key(mt: MoiTruong) -> None:
    kiem(mt.api(S["sv"]).post("/loans", {"barcode": "0100500001", "campus_id": S["cs1"]}), 400)


def test_muon_cuon_dang_muon_va_luan_van(mt: MoiTruong) -> None:
    sv2 = mt.api(S["sv2"])
    assert (
        kiem(sv2.post("/loans", {"barcode": "0100500000", "campus_id": S["cs1"]}, idem="k-muon-2"), 409).json()["code"]
        == "COPY_NOT_AVAILABLE"
    )
    assert (
        kiem(sv2.post("/loans", {"barcode": "0100500300", "campus_id": S["cs1"]}, idem="k-muon-3"), 422).json()["code"]
        == "IN_LIBRARY_USE_ONLY"
    )


def test_dat_truoc_giu_sach_khi_tra(mt: MoiTruong) -> None:
    sv, sv2, cs1 = mt.api(S["sv"]), mt.api(S["sv2"]), S["cs1"]
    kiem(sv.post("/loans", {"barcode": "0100500001", "campus_id": cs1}, idem="k-muon-4"), 201)
    title = mot("SELECT id FROM title WHERE name = 'Học máy cơ bản'")
    res = kiem(sv2.post("/reservations", {"title_id": str(title["id"]), "pickup_campus_id": cs1}), 201).json()
    assert res["queue_position"] == 1
    assert kiem(sv.post(f"/loans/{S['loan_id']}/renew"), 422).json()["code"] == "RENEW_HAS_RESERVATION"
    kiem(sv.post("/returns", {"barcode": "0100500000", "campus_id": cs1}, idem="k-tra-1"), 201)
    assert mot("SELECT status FROM reservation WHERE id = :id", {"id": res["id"]})["status"] == "READY"
    kiem(sv.post("/loans", {"barcode": "0100500000", "campus_id": cs1}, idem="k-muon-5"), 409)
    kiem(sv2.post("/loans", {"barcode": "0100500000", "campus_id": cs1}, idem="k-muon-6"), 201)
    assert mot("SELECT status FROM reservation WHERE id = :id", {"id": res["id"]})["status"] == "FULFILLED"


def test_gia_han(mt: MoiTruong) -> None:
    sv = mt.api(S["sv"])
    lo = kiem(sv.post("/loans", {"barcode": "0100500100", "campus_id": S["cs1"]}, idem="k-muon-7"), 201).json()["loan"]
    r = kiem(sv.post(f"/loans/{lo['id']}/renew"), 201).json()
    assert r["renew_count"] == 1
    assert str(r["due_date"]) > str(lo["due_date"])
    assert kiem(sv.post(f"/loans/{lo['id']}/renew"), 422).json()["code"] == "RENEW_MAX_RENEWALS"


def test_qua_han_phat_va_tra_phat(mt: MoiTruong) -> None:
    sv, tt = mt.api(S["sv"]), mt.api(S["thu_thu"])
    db.exec("""UPDATE loan SET due_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 3
               WHERE copy_id = (SELECT id FROM copy WHERE barcode = '0100500001')""")
    assert nhac_han.chay()["sent"] > 0
    assert nhac_han.chay()["sent"] == 0  # không gửi trùng
    assert kiem(sv.get("/me"), 200).json()["can_borrow"] is False
    fines = kiem(sv.get("/me/fines?status=UNPAID"), 200).json()
    assert fines[0]["amount"] == 3000
    fid = fines[0]["id"]
    kiem(sv.post(f"/fines/{fid}/pay", idem="k-phat-0"), 409)  # chưa trả sách
    tra = kiem(tt.post("/counter/returns", {"barcode": "0100500001", "campus_id": S["cs1"]}), 201).json()
    assert tra["fine_amount"] == 3000
    mien = kiem(tt.post(f"/admin/fines/{fid}/waive", {"reason": "xin miễn"}), 403)
    assert "Chỉ quản trị" in mien.json()["message"]
    p1 = kiem(sv.post(f"/fines/{fid}/pay", idem="k-phat-1"), 201).json()
    p2 = kiem(sv.post(f"/fines/{fid}/pay", idem="k-phat-2"), 201).json()
    assert "momo" in p1["payment"]["pay_url"]
    assert p2["payment"]["payment_ref"] == p1["payment"]["payment_ref"]
    nb = mt.noi_bo()
    kiem(nb.post(f"/internal/payments/fines/{fid}/succeeded", {"payment_ref": "sai", "amount": 3000}), 409)
    for _ in range(2):
        kiem(
            nb.post(
                f"/internal/payments/fines/{fid}/succeeded",
                {"payment_ref": p1["payment"]["payment_ref"], "amount": 3000},
            ),
            200,
        )
    assert mot("SELECT status FROM fine WHERE id = :id", {"id": fid})["status"] == "PAID"
    assert sv.get("/me").json()["can_borrow"] is True


def test_dong_bo_offline(mt: MoiTruong) -> None:
    tt = mt.api(S["thu_thu"])
    tx = [
        {
            "client_txn_id": "off-00000001",
            "type": "BORROW",
            "reader": "23510001",
            "barcode": "0100500200",
            "occurred_at": luc(-3600),
        },
        {
            "client_txn_id": "off-00000002",
            "type": "BORROW",
            "reader": "MG-0093381",
            "barcode": "0100500200",
            "occurred_at": luc(-1800),
        },
    ]
    r = kiem(tt.post("/counter/sync", {"campus_id": S["cs1"], "transactions": tx}), 201).json()
    assert [x["result"] for x in r] == ["APPLIED", "CONFLICT"]
    r2 = kiem(tt.post("/counter/sync", {"campus_id": S["cs1"], "transactions": tx}), 201).json()
    assert [x["result"] for x in r2] == ["DUPLICATE", "DUPLICATE"]
    assert len(kiem(tt.get(f"/counter/conflicts?campus_id={S['cs1']}"), 200).json()) == 1


def test_chinh_sach_chong_ngay(mt: MoiTruong) -> None:
    p = {
        "user_group": "STUDENT",
        "material_type": "BOOK",
        "max_items": 5,
        "loan_days": 30,
        "max_renewals": 1,
        "renew_days": 15,
        "fine_per_day": 1000,
        "effective_from": "2026-06-01",
    }
    kiem(mt.api(S["thu_thu"]).post("/admin/loan-policies", p), 403)
    assert kiem(mt.api(S["quan_tri"]).post("/admin/loan-policies", p), 409).json()["code"] == "POLICY_OVERLAP"


def test_nhap_danh_muc_dry_run(mt: MoiTruong) -> None:
    r = kiem(
        mt.api(S["quan_tri"]).post(
            "/admin/catalog/import",
            {
                "dry_run": True,
                "items": [
                    {
                        "name": "Sách mới",
                        "copies": [
                            {"barcode": "0100500000", "campus_code": "CS1"},
                            {"barcode": "X1", "campus_code": "CS9"},
                        ],
                    }
                ],
            },
        ),
        201,
    ).json()
    assert sorted(e["error"] for e in r["errors"]) == ["BARCODE_EXISTS", "UNKNOWN_CAMPUS"]


# ===================== 03 + 04 In ấn: trả tiền theo lệnh, nhả bằng QR trên máy =====================


def gui_va_tra(mt: MoiTruong, token: str, body: dict[str, Any], key: str) -> dict[str, Any]:
    """Gửi lệnh và giả lập BE 2 báo đã nhận tiền."""
    q = kiem(mt.api(token).post("/print-jobs/quote", body), 200).json()
    j = kiem(mt.api(token).post("/print-jobs", {"quote_id": q["quote_id"]}, idem=key), 201).json()
    if j["status"] == "AWAITING_PAYMENT":
        kiem(
            mt.noi_bo().post(
                f"/internal/payments/print-jobs/{j['id']}/succeeded",
                {"payment_ref": j["payment"]["payment_ref"], "amount": j["amount_held"]},
            ),
            200,
        )
    return j


def test_tai_file_dem_trang(mt: MoiTruong) -> None:
    S["user_id"] = str(mot("SELECT id FROM app_user WHERE student_code = '22510423'")["id"])
    f = tai_file(mt, S["sv"], 12)
    assert f["status"] == "READY"
    assert f["page_count"] == 12
    S["file_id"] = f["id"]
    kiem(mt.api(S["sv2"]).get(f"/print-files/{f['id']}"), 404)  # người khác không xem được


def test_xem_gia_va_gui_lenh(mt: MoiTruong) -> None:
    sv = mt.api(S["sv"])
    q = kiem(
        sv.post(
            "/print-jobs/quote",
            {
                "file_id": S["file_id"],
                "campus_id": S["cs1"],
                "copies": 1,
                "paper_size": "A4",
                "color": "BW",
                "duplex": True,
            },
        ),
        200,
    ).json()
    assert (q["sheets"], q["free_sheets"], q["paid_sheets"], q["total"]) == (6, 3, 3, 3 * 750)
    j = kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="k-in-1"), 201).json()
    assert j["status"] == "AWAITING_PAYMENT"
    assert j["payment_mode"] == "PER_JOB"
    assert j["payment"]["qr_content"]
    S["job_id"] = j["id"]
    assert kiem(sv.get("/me/free-quota"), 200).json()["held"] == 3
    kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="k-in-2"), 409)  # dùng lại báo giá
    r = kiem(sv.post("/print-jobs/release", {"printer_qr": QR_MAY}, idem="k-nha-0"), 404)
    assert r.json()["code"] == "NO_JOB_TO_RELEASE"


def test_be2_bao_nhan_tien(mt: MoiTruong) -> None:
    jid, nb = S["job_id"], mt.noi_bo()
    j = mot("SELECT payment_ref, amount_held FROM print_job WHERE id = :id", {"id": jid})
    url = f"/internal/payments/print-jobs/{jid}/succeeded"
    kiem(nb.post(url, {"payment_ref": j["payment_ref"], "amount": 1}), 422)
    r = kiem(nb.post(url, {"payment_ref": j["payment_ref"], "amount": j["amount_held"]}), 200).json()
    assert r["status"] == "HELD"
    assert r["amount_paid"] == 2250
    kiem(nb.post(url, {"payment_ref": j["payment_ref"], "amount": j["amount_held"]}), 200)
    kiem(mt.client.post(url, json={"payment_ref": j["payment_ref"], "amount": j["amount_held"]}), 401)


def test_thu_thu_khong_thay_ten_file(mt: MoiTruong) -> None:
    r = kiem(mt.api(S["thu_thu"]).get(f"/print-jobs/{S['job_id']}"), 200).json()
    assert "original_name" not in r
    assert mt.api(S["sv"]).get(f"/print-jobs/{S['job_id']}").json()["original_name"] == "BaoCao.pdf"


def test_quet_qr_may_in(mt: MoiTruong) -> None:
    sv, cs1 = mt.api(S["sv"]), S["cs1"]
    assert (
        kiem(sv.post("/print-jobs/release", {"printer_qr": "https://la.vn/x"}, idem="k-nha-1"), 422).json()["code"]
        == "PRINTER_QR_INVALID"
    )
    assert (
        kiem(sv.post("/print-jobs/release", {"printer_qr": "SLP1.KHONG-CO"}, idem="k-nha-2"), 404).json()["code"]
        == "PRINTER_NOT_FOUND"
    )
    db.exec("""UPDATE campus SET self_service_networks = '["10.20.0.0/16"]' WHERE id = :id""", {"id": cs1})
    r = kiem(sv.post("/print-jobs/release", {"printer_qr": QR_MAY}, idem="k-nha-3", ip="113.161.1.1"), 403)
    assert r.json()["code"] == "OUTSIDE_LIBRARY_NETWORK"
    kiem(sv.post("/print-jobs/release", {"printer_qr": QR_MAY}, idem="k-nha-4", ip="10.20.3.4"), 200)
    db.exec("UPDATE campus SET self_service_networks = '[]' WHERE id = :id", {"id": cs1})
    assert next(d for d in mt.be2.dispatched if d["jobId"] == S["job_id"])["printerId"] == "prn-cs1-t1-01"
    kiem(sv.post("/print-jobs/release", {"printer_qr": QR_MAY}, idem="k-nha-5"), 404)  # không nhả hai lần


def test_ket_giay_tinh_dung_va_hoan_chenh(mt: MoiTruong) -> None:
    jid, nb = S["job_id"], mt.noi_bo()
    ev = [
        {
            "event_id": "ev-1",
            "job_id": jid,
            "printer_id": "prn-cs1-t1-01",
            "event_type": "PROGRESS",
            "sheets": 2,
            "occurred_at": luc(),
        },
        {
            "event_id": "ev-2",
            "job_id": jid,
            "printer_id": "prn-cs1-t1-01",
            "event_type": "JAM",
            "sheets": 4,
            "occurred_at": luc(1),
        },
    ]
    kiem(nb.post("/internal/print-jobs/events", {"events": ev}), 200)
    dup = kiem(nb.post("/internal/print-jobs/events", {"events": ev}), 200).json()
    assert all(r["reason"] == "DUPLICATE" for r in dup["results"])
    la = kiem(
        nb.post("/internal/print-jobs/events", {"events": [{**ev[1], "event_id": "ev-la", "printer_id": "prn-khac"}]}),
        200,
    ).json()
    assert la["results"][0]["reason"] == "PRINTER_MISMATCH"
    j = mot("SELECT * FROM print_job WHERE id = :id", {"id": jid})
    assert (j["status"], j["sheets_printed"], j["free_sheets_used"]) == ("PARTIAL", 4, 3)
    assert (j["amount_captured"], j["amount_refunded"], j["settlement"]) == (750, 1500, "DONE")
    assert next(r for r in mt.be2.refunds if r["paymentRef"] == j["payment_ref"])["amount"] == 1500
    q = mt.api(S["sv"]).get("/me/free-quota").json()
    assert (q["used"], q["held"]) == (3, 0)


def test_may_den_trang_bo_qua_lenh_mau_agent_mat_ket_noi(mt: MoiTruong) -> None:
    sv2 = mt.api(S["sv2"])
    f = tai_file(mt, S["sv2"], 2)
    j = gui_va_tra(
        mt,
        S["sv2"],
        {"file_id": f["id"], "campus_id": S["cs1"], "copies": 1, "paper_size": "A4", "color": "COLOR", "duplex": False},
        "k-mau-1",
    )
    r = kiem(sv2.post("/print-jobs/release", {"printer_qr": QR_MAY_DEN_TRANG}, idem="k-mau-2"), 409).json()
    assert r["details"]["skipped"][0]["reason"] == "PRINTER_NO_COLOR"
    mt.be2.dispatch_fails = True
    r2 = kiem(sv2.post("/print-jobs/release", {"printer_qr": QR_MAY}, idem="k-mau-3"), 409).json()
    assert r2["details"]["skipped"][0]["reason"] == "AGENT_OFFLINE"
    mt.be2.dispatch_fails = False
    assert mot("SELECT status, printer_id FROM print_job WHERE id = :id", {"id": j["id"]}) == {
        "status": "HELD",
        "printer_id": None,
    }


def test_huy_het_han_tien_ve_muon(mt: MoiTruong) -> None:
    sv2, nb = mt.api(S["sv2"]), mt.noi_bo()
    held = kiem(sv2.get("/me/print-jobs?status=HELD"), 200).json()[0]
    kiem(mt.api(S["sv"]).post(f"/print-jobs/{held['id']}/cancel"), 404)
    c = kiem(sv2.post(f"/print-jobs/{held['id']}/cancel"), 200).json()
    assert c["status"] == "CANCELLED"
    assert c["amount_refunded"] == held["amount_paid"]

    f = tai_file(mt, S["sv2"], 1)
    q = kiem(
        sv2.post(
            "/print-jobs/quote",
            {
                "file_id": f["id"],
                "campus_id": S["cs1"],
                "copies": 1,
                "paper_size": "A4",
                "color": "COLOR",
                "duplex": False,
            },
        ),
        200,
    ).json()
    j = kiem(sv2.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="k-tre-1"), 201).json()
    db.exec("UPDATE print_job SET expires_at = now() - interval '1 minute' WHERE id = :id", {"id": j["id"]})
    assert lenh_in.xu_ly_het_han() == 1
    assert mot("SELECT status, status_reason FROM print_job WHERE id = :id", {"id": j["id"]}) == {
        "status": "EXPIRED",
        "status_reason": "PAYMENT_TIMEOUT",
    }
    # MoMo báo tiền về sau khi lệnh đã hết hạn → ghi nhận và hoàn toàn bộ
    kiem(
        nb.post(
            f"/internal/payments/print-jobs/{j['id']}/succeeded",
            {"payment_ref": j["payment"]["payment_ref"], "amount": j["amount_held"]},
        ),
        200,
    )
    assert (
        next(r for r in mt.be2.refunds if r["paymentRef"] == j["payment"]["payment_ref"])["amount"] == j["amount_held"]
    )


def test_be2_sap_luc_hoan_tien(mt: MoiTruong) -> None:
    f = tai_file(mt, S["sv2"], 2)
    j = gui_va_tra(
        mt,
        S["sv2"],
        {"file_id": f["id"], "campus_id": S["cs1"], "copies": 1, "paper_size": "A4", "color": "COLOR", "duplex": False},
        "k-in-5",
    )
    kiem(mt.api(S["sv2"]).post("/print-jobs/release", {"printer_qr": QR_MAY}, idem="k-in-5r"), 200)
    mt.be2.down = True
    kiem(
        mt.noi_bo().post(
            "/internal/print-jobs/events",
            {
                "events": [
                    {"event_id": "ev-x", "job_id": j["id"], "event_type": "ERROR", "sheets": 1, "occurred_at": luc()}
                ]
            },
        ),
        200,
    )
    assert mot("SELECT status, settlement FROM print_job WHERE id = :id", {"id": j["id"]}) == {
        "status": "PARTIAL",
        "settlement": "PENDING",
    }
    mt.be2.down = False
    lenh_in.quyet_toan_ton()
    assert mot("SELECT settlement, amount_refunded FROM print_job WHERE id = :id", {"id": j["id"]}) == {
        "settlement": "DONE",
        "amount_refunded": 2000,
    }


def test_che_do_vi_giu_tien(mt: MoiTruong, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "PAYMENT_MODE", "WALLET")
    sv = mt.api(S["sv"])
    f = tai_file(mt, S["sv"], 20)
    body = {
        "file_id": f["id"],
        "campus_id": S["cs1"],
        "copies": 2,
        "paper_size": "A4",
        "color": "COLOR",
        "duplex": False,
    }
    mt.be2.balances[S["user_id"]] = 100_000
    q1 = kiem(sv.post("/print-jobs/quote", body), 200).json()
    q2 = kiem(sv.post("/print-jobs/quote", body), 200).json()
    assert q1["total"] == 80_000
    with ThreadPoolExecutor(2) as ex:
        a, b = ex.map(
            lambda x: sv.post("/print-jobs", {"quote_id": x[0]}, idem=x[1]),
            [(q1["quote_id"], "k-dong-thoi-1"), (q2["quote_id"], "k-dong-thoi-2")],
        )
    assert sorted([a.status_code, b.status_code]) == [201, 402]
    ok = (a if a.status_code == 201 else b).json()
    assert ok["payment_mode"] == "WALLET"
    kiem(sv.post("/print-jobs/release", {"printer_qr": QR_MAY}, idem="k-vi-nha"), 200)
    kiem(
        mt.noi_bo().post(
            "/internal/print-jobs/events",
            {
                "events": [
                    {"event_id": "ev-vi", "job_id": ok["id"], "event_type": "DONE", "sheets": 40, "occurred_at": luc()}
                ]
            },
        ),
        200,
    )
    j = mot("SELECT hold_ref FROM print_job WHERE id = :id", {"id": ok["id"]})
    assert mt.be2.holds[j["hold_ref"]]["captured"] == 80_000


# ===================== Hoàn tiền in lỗi (SQ-07) =====================


def test_hoan_tien_co_log_ket_giay(mt: MoiTruong) -> None:
    nb = mt.noi_bo()
    S["thu_thu_id"] = str(mot("SELECT id FROM app_user WHERE email = 'thuthu.cs1@truong.edu.vn'")["id"])
    S["quan_tri_id"] = str(mot("SELECT id FROM app_user WHERE email = 'quantri@truong.edu.vn'")["id"])
    tt, sv_id = S["thu_thu_id"], S["user_id"]
    j = mot("SELECT id, amount_captured FROM print_job WHERE user_id = :u AND status = 'PARTIAL' LIMIT 1", {"u": sv_id})
    chk = kiem(nb.get(f"/internal/print-jobs/{j['id']}/refund-check?requested_by={tt}"), 200).json()
    assert chk["has_error_log"] is True
    assert chk["allowed_for_librarian"] is True
    url = f"/internal/print-jobs/{j['id']}/refunds"
    kiem(nb.post(url, {"amount": j["amount_captured"] + 1, "reason": "Kẹt giấy", "requested_by": tt}), 422)
    assert kiem(nb.post(url, {"reason": "Kẹt giấy", "requested_by": sv_id}), 403).json()["code"] == "SELF_REFUND"
    r = kiem(nb.post(url, {"reason": "Kẹt giấy tờ thứ 5", "requested_by": tt}), 200).json()
    assert (r["amount"], r["free_sheets"]) == (750, 3)
    assert r["payment_ref"]
    assert kiem(nb.post(url, {"reason": "Gửi lại", "requested_by": tt}), 409).json()["code"] == "REFUND_ALREADY_DONE"


def test_hoan_tien_can_quan_tri(mt: MoiTruong, monkeypatch: pytest.MonkeyPatch) -> None:
    nb, tt, qt = mt.noi_bo(), S["thu_thu_id"], S["quan_tri_id"]
    j = mot("SELECT id FROM print_job WHERE status = 'COMPLETED' AND amount_captured > 0 LIMIT 1")
    url = f"/internal/print-jobs/{j['id']}/refunds"
    assert (
        kiem(nb.post(url, {"reason": "Bản in mờ", "requested_by": tt}), 422).json()["code"]
        == "NEEDS_ADMIN_NO_ERROR_LOG"
    )
    kiem(nb.post(url, {"reason": "Bản in mờ", "requested_by": tt, "approved_by": tt}), 422)
    kiem(nb.post(url, {"reason": "Bản in mờ", "requested_by": tt, "approved_by": qt}), 200)

    monkeypatch.setattr(settings, "REFUND_MAX_COUNT_PER_READER_30D", 1)
    k = mot(
        "SELECT id, user_id FROM print_job WHERE status = 'PARTIAL' AND id NOT IN (SELECT job_id FROM print_refund) LIMIT 1"
    )
    db.exec(
        """INSERT INTO print_refund (job_id, user_id, amount, reason, has_error_log, requested_by)
               SELECT id, user_id, 0, 'giả lập lần trước', true, :tt FROM print_job
               WHERE user_id = :u AND status = 'CANCELLED' LIMIT 1""",
        {"u": k["user_id"], "tt": tt},
    )
    lim = kiem(nb.post(f"/internal/print-jobs/{k['id']}/refunds", {"reason": "Lỗi máy", "requested_by": tt}), 422)
    assert lim.json()["code"] == "NEEDS_ADMIN_READER_LIMIT"


def test_hoan_tien_tu_web_quan_tri(mt: MoiTruong) -> None:
    """Thủ thư ghi nhận trên web; BE 2 sập lúc đó thì job gọi lại, không hoàn hai lần."""
    tt, kt = mt.api(S["thu_thu"]), mt.api(S["ke_toan"])
    k = mot(
        """SELECT id, amount_captured, payment_ref FROM print_job
           WHERE status = 'PARTIAL' AND payment_ref IS NOT NULL AND id NOT IN (SELECT job_id FROM print_refund) LIMIT 1"""
    )
    chk = kiem(tt.get(f"/admin/print-jobs/{k['id']}/refund-check"), 200).json()
    assert chk["has_error_log"] is True
    kiem(mt.api(S["sv"]).post(f"/admin/print-jobs/{k['id']}/refunds", {"reason": "Kẹt giấy"}), 403)
    mt.be2.down = True
    try:
        r = kiem(tt.post(f"/admin/print-jobs/{k['id']}/refunds", {"reason": "Kẹt giấy khay 2"}), 201).json()
    finally:
        mt.be2.down = False
    assert r["transfer_status"] == "PENDING"
    assert kiem(tt.post(f"/admin/print-jobs/{k['id']}/refunds", {"reason": "Lại"}), 409).json()["code"] == (
        "REFUND_ALREADY_DONE"
    )
    hoan_tien.chuyen_tien_ton()
    hoan_tien.chuyen_tien_ton()
    lan = [x for x in mt.be2.refunds if x["paymentRef"] == k["payment_ref"] and x["reason"] == "PRINT_ERROR_MANUAL"]
    assert len(lan) == 1 and lan[0]["amount"] == r["amount"]
    ds = kiem(kt.get(f"/admin/print-refunds?campus_id={S['cs1']}"), 200).json()
    dong = next(x for x in ds if x["job_id"] == str(k["id"]))
    assert dong["transfer_status"] == "DONE"
    assert dong["requested_by_name"]
    assert "file_name" not in dong
    kiem(tt.get(f"/admin/print-refunds?campus_id={S['cs2']}"), 403)


def test_tim_ban_sach_theo_ma_vach(mt: MoiTruong) -> None:
    tt = mt.api(S["thu_thu"])
    ds = kiem(tt.get("/admin/copies?barcode=0100500000"), 200).json()
    assert len(ds) == 1 and ds[0]["barcode"] == "0100500000" and ds[0]["title_name"]
    theo_dau = kiem(tt.get(f"/admin/copies?title_id={ds[0]['title_id']}"), 200).json()
    assert any(x["id"] == ds[0]["id"] for x in theo_dau)
    kiem(tt.get("/admin/copies"), 400)


def test_thu_thu_xem_phat_ban_doc(mt: MoiTruong) -> None:
    ds = kiem(mt.api(S["thu_thu"]).get(f"/admin/fines?user_id={S['user_id']}"), 200).json()
    assert ds and all("title_name" in x and "status" in x for x in ds)
    kiem(mt.api(S["sv"]).get(f"/admin/fines?user_id={S['user_id']}"), 403)


# ===================== 04 Chế độ sự cố rút gọn =====================


def test_su_co_chi_quan_tri_bat_in_mien_phi_co_han_muc(mt: MoiTruong) -> None:
    cs1, sv2 = S["cs1"], mt.api(S["sv2"])
    body = {"scope": "CAMPUS", "campus_id": cs1, "reason": "Mất kết nối cổng thanh toán"}
    kiem(mt.api(S["thu_thu"]).post("/admin/incidents", body), 403)
    r = kiem(mt.api(S["quan_tri"]).post("/admin/incidents", {**body, "per_user_sheet_limit": 5}), 201).json()
    S["incident_id"] = str(r["id"])
    assert str(mt.api(S["sv"]).get(f"/incidents/active?campus_id={cs1}").json()["id"]) == S["incident_id"]
    # tự tắt sau 1 giờ (đã chốt)
    tt = mot("SELECT auto_end_at - started_at AS d FROM incident_mode WHERE id = :id", {"id": S["incident_id"]})
    assert tt["d"] == timedelta(hours=1)
    f = tai_file(mt, S["sv2"], 8, "a.pdf")
    base = {"file_id": f["id"], "campus_id": cs1, "copies": 1, "paper_size": "A4", "color": "BW"}
    assert (
        kiem(sv2.post("/print-jobs/quote", {**base, "duplex": False}), 422).json()["code"] == "INCIDENT_LIMIT_EXCEEDED"
    )
    q = kiem(sv2.post("/print-jobs/quote", {**base, "duplex": True}), 200).json()
    assert q["incident_mode"] is True
    assert q["total"] == 0
    j = kiem(sv2.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="k-sc-1"), 201).json()
    assert j["status"] == "HELD"
    kiem(sv2.post("/print-jobs/release", {"printer_qr": QR_MAY}, idem="k-sc-2"), 200)
    kiem(
        mt.noi_bo().post(
            "/internal/print-jobs/events",
            {
                "events": [
                    {"event_id": "ev-sc", "job_id": j["id"], "event_type": "DONE", "sheets": 4, "occurred_at": luc()}
                ]
            },
        ),
        200,
    )
    rep = kiem(mt.api(S["thu_thu"]).get(f"/admin/incidents/{S['incident_id']}/report"), 200).json()
    assert rep["totals"]["sheets"] == 4


def test_tat_su_co(mt: MoiTruong) -> None:
    kiem(mt.api(S["quan_tri"]).post(f"/admin/incidents/{S['incident_id']}/end"), 201)
    kiem(mt.client.post("/agent/heartbeat", json={}), 404)  # API agent cũ không còn ở BE 1


# ===================== Dữ liệu cá nhân và thời hạn lưu =====================


def test_xuat_du_lieu(mt: MoiTruong) -> None:
    r = kiem(mt.api(S["sv"]).get("/me/data-export"), 200)
    assert r.json()["profile"]["student_code"] == "22510423"
    assert len(r.json()["loans"]) > 0
    assert "storage_key" not in r.text


def test_rut_dong_y(mt: MoiTruong) -> None:
    lan = mt.api(mt.dang_nhap("lan.gv@truong.edu.vn"))
    kiem(lan.post("/me/consents", {"consent_version": "2026-09"}), 201)
    kiem(lan.post("/me/consents/withdraw"), 200)
    me = kiem(lan.get("/me"), 200).json()
    assert me["can_print"] is False
    assert me["consent_required"] is True
    kiem(lan.post("/me/consents", {"consent_version": "2026-09"}), 201)
    assert lan.get("/me").json()["can_borrow"] is True


def test_yeu_cau_xoa(mt: MoiTruong) -> None:
    sv, qt = mt.api(S["sv"]), mt.api(S["quan_tri"])
    r = kiem(sv.post("/me/data-requests", {"kind": "DELETE", "reason": "Tốt nghiệp"}), 201).json()
    kiem(sv.post("/me/data-requests", {"kind": "DELETE"}), 409)
    kiem(mt.api(S["thu_thu"]).get("/admin/data-requests"), 403)
    x = kiem(qt.post(f"/admin/data-requests/{r['id']}/process", {"approve": True}), 409)
    assert x.json()["code"] == "HAS_OBLIGATIONS"
    moi = mt.api(mt.dang_nhap("moi.sv@truong.edu.vn"))
    moi_id = moi.get("/me").json()["user"]["id"]
    r2 = kiem(moi.post("/me/data-requests", {"kind": "DELETE"}), 201).json()
    kiem(qt.post(f"/admin/data-requests/{r2['id']}/process", {"approve": True, "note": "Đã kiểm tra"}), 200)
    u = mot("SELECT * FROM app_user WHERE id = :id", {"id": moi_id})
    assert u["status"] == "ANONYMIZED"
    assert u["email"].endswith("@an-danh.invalid")
    assert mot("SELECT user_id FROM data_request WHERE id = :id", {"id": r2["id"]})["user_id"] is None
    kiem(mt.client.post("/auth/dev-login", json={"email": "moi.sv@truong.edu.vn"}), 200)


def test_khoa_mo_khoa_ban_doc(mt: MoiTruong) -> None:
    id = str(mot("SELECT id FROM app_user WHERE student_code = '23510001'")["id"])
    tt = mt.api(S["thu_thu"])
    kiem(tt.post(f"/admin/readers/{id}/lock", {"reason": "Vi phạm nội quy phòng đọc"}), 200)
    assert mt.api(S["sv2"]).get("/me").json()["can_print"] is False
    kiem(tt.post(f"/admin/readers/{id}/unlock", {"reason": "Hết thời hạn kỷ luật"}), 200)


def test_job_thoi_han_luu(mt: MoiTruong) -> None:
    db.exec("UPDATE loan SET returned_at = now() - interval '30 months' WHERE returned_at IS NOT NULL")
    lan = mot("SELECT id FROM app_user WHERE email = 'lan.gv@truong.edu.vn'")["id"]
    db.exec(
        "UPDATE app_user SET status = 'GRADUATED', inactive_since = now() - interval '13 months' WHERE id = :id",
        {"id": lan},
    )
    kq = du_lieu_ca_nhan.ap_thoi_han_luu()
    assert kq["loans_detached"] > 0
    assert kq["accounts_anonymized"] == 1
    assert mot("SELECT count(*) AS n FROM loan WHERE returned_at IS NOT NULL AND user_id IS NOT NULL")["n"] == 0
    assert mot("SELECT count(*) AS n FROM loan WHERE user_id IS NULL AND user_group IS NULL")["n"] == 0


def test_noi_bo_can_service_token(mt: MoiTruong) -> None:
    uid = S["user_id"]
    kiem(mt.client.get(f"/internal/users/{uid}"), 401)
    assert kiem(mt.noi_bo().get(f"/internal/users/{uid}"), 200).json()["user_group"] == "STUDENT"


def test_pdf_mau_hop_le() -> None:
    assert pdf(1).startswith(b"%PDF")
