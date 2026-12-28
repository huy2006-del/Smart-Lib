"""E2E test cho đầy đủ 7 nhóm lỗi gấp (Người 5):
1. Giả IP (X-Forwarded-For từ proxy không tin cậy)
2. Rút đồng ý rồi in / mượn (toàn bộ luồng kể cả tải file, báo giá, tạo lệnh, nhả lệnh đã HELD)
3. Thủ thư truy cập cơ sở khác (thư viện, in ấn, hoàn tiền, sự cố)
4. Thu hồi quyền / reset 2FA qua HTTP API
5. Callback thanh toán đảo thứ tự
6. Hoàn tiền đồng thời vượt hạn mức 30 ngày (đa luồng thật)
7. Phiên nhân sự hết hạn tuyệt đối 12 giờ
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient as RawTestClient

from app.core.bao_mat import giai_token, ky_token
from app.core.config import settings
from app.core.db import db
from app.core.thoi_gian import bay_gio
from app.dinh_danh.domain.totp import buoc_hien_tai, ma_tai_buoc
from tests.e2e.ho_tro import dung_moi_truong, kiem, tai_file

pytestmark = pytest.mark.db


def test_1_gia_ip_tu_client_khong_tin_cay_bi_chan() -> None:
    mt = dung_moi_truong()
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    sv, qt = mt.api(t_sv), mt.api(t_qt)
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    kiem(qt.put(f"/admin/campuses/{cs1}/networks", {"cidrs": ["10.20.0.0/16"]}), 200)

    # Client trực tiếp từ IP công cộng (không thuộc TRUSTED_PROXIES=192.0.2.10/32) tự giả mạo X-Forwarded-For
    untrusted = RawTestClient(mt.client.app, client=("203.0.113.55", 55555))
    h = {"Authorization": f"Bearer {t_sv}", "X-Forwarded-For": "10.20.1.10", "Idempotency-Key": "spoof-1"}

    cur = kiem(untrusted.get("/campuses/current", headers=h), 200).json()
    assert cur == {"in_library_network": False, "campus": None}

    r_loan = kiem(untrusted.post("/loans", json={"barcode": "0100500000"}, headers=h), 403)
    assert r_loan.json()["code"] == "OUTSIDE_LIBRARY_NETWORK"

    r_rel = kiem(
        untrusted.post(
            "/print-jobs/release",
            json={"printer_qr": "SLP1.CS1-T1-01"},
            headers={**h, "Idempotency-Key": "spoof-2"},
        ),
        403,
    )
    assert r_rel.json()["code"] == "OUTSIDE_LIBRARY_NETWORK"


def test_2_rut_dong_y_chan_tat_ca_luong_in_va_muon() -> None:
    mt = dung_moi_truong()
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    t_tt = mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    sv, tt = mt.api(t_sv), mt.api(t_tt)
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]

    # Tạo sẵn 1 file + 1 báo giá + 1 lệnh HELD (miễn phí 2 tờ) trước khi rút đồng ý
    f = tai_file(mt, t_sv, 2, "BaiTap.pdf")
    q = kiem(
        sv.post(
            "/print-jobs/quote",
            {"file_id": f["id"], "campus_id": cs1, "copies": 1, "paper_size": "A4", "color": "BW", "duplex": False},
        ),
        200,
    ).json()
    j = kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="n5-wd-0"), 201).json()
    assert j["status"] == "HELD"

    # Rút đồng ý
    kiem(sv.post("/me/consents/withdraw"), 200)

    # Mọi thao tác in (kể cả tải file, hoàn tất, báo giá, tạo lệnh, retry-hold, nhả lệnh đã HELD) đều bị chặn 403 CONSENT_REQUIRED
    assert (
        kiem(
            sv.post("/print-files", {"original_name": "a.pdf", "content_type": "application/pdf", "size_bytes": 100}),
            403,
        ).json()["code"]
        == "CONSENT_REQUIRED"
    )
    assert kiem(sv.post(f"/print-files/{f['id']}/complete"), 403).json()["code"] == "CONSENT_REQUIRED"
    assert (
        kiem(
            sv.post(
                "/print-jobs/quote",
                {"file_id": f["id"], "campus_id": cs1, "copies": 1, "paper_size": "A4", "color": "BW", "duplex": False},
            ),
            403,
        ).json()["code"]
        == "CONSENT_REQUIRED"
    )
    assert (
        kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="n5-wd-1"), 403).json()["code"]
        == "CONSENT_REQUIRED"
    )
    assert kiem(sv.post(f"/print-jobs/{j['id']}/retry-hold"), 403).json()["code"] == "CONSENT_REQUIRED"
    assert (
        kiem(sv.post("/print-jobs/release", {"printer_qr": "SLP1.CS1-T1-01"}, idem="n5-wd-2"), 403).json()["code"]
        == "CONSENT_REQUIRED"
    )

    # Mượn tự phục vụ, đặt trước và mượn tại quầy cũng đều chặn 403 CONSENT_REQUIRED
    assert (
        kiem(sv.post("/loans", {"barcode": "0100500000", "campus_id": cs1}, idem="n5-wd-3"), 403).json()["code"]
        == "CONSENT_REQUIRED"
    )
    title_id = str(db.one("SELECT id FROM title LIMIT 1")["id"])  # type: ignore[index]
    assert (
        kiem(sv.post("/reservations", {"title_id": title_id, "pickup_campus_id": cs1}), 403).json()["code"]
        == "CONSENT_REQUIRED"
    )
    assert (
        kiem(tt.post("/counter/loans", {"reader": "22510423", "barcode": "0100500000", "campus_id": cs1}), 403).json()[
            "code"
        ]
        == "CONSENT_REQUIRED"
    )

    # Đồng ý lại → nhả lệnh đã HELD thành công
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    kiem(sv.post("/print-jobs/release", {"printer_qr": "SLP1.CS1-T1-01"}, idem="n5-wd-4"), 200)


def test_3_thu_thu_bi_chan_truy_cap_co_so_khac() -> None:
    mt = dung_moi_truong()
    t_tt = mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    tt, qt = mt.api(t_tt), mt.api(t_qt)
    cs2 = str(db.one("SELECT id FROM campus WHERE code = 'CS2'")["id"])  # type: ignore[index]
    title_id = str(db.one("SELECT id FROM title LIMIT 1")["id"])  # type: ignore[index]

    # Tạo 1 bản sách ở CS2 bằng quyền quản trị
    cp2 = kiem(
        qt.post("/admin/copies", {"title_id": title_id, "barcode": "CS2-BC-01", "campus_id": cs2, "shelf_code": "A1"}),
        201,
    ).json()

    # Thủ thư CS1 không thấy bản sách CS2, không chuyển kệ, không báo mất, không nhập danh mục vào CS2, không xem lệnh in CS2
    assert kiem(tt.get("/admin/copies?barcode=CS2-BC-01"), 200).json() == []
    kiem(tt.c.patch(f"/admin/copies/{cp2['id']}/shelf", json={"shelf_code": "B9"}, headers=tt.h), 403)
    kiem(tt.post(f"/admin/copies/{cp2['id']}/loss", {"type": "LOST", "amount": 50000, "note": "mất"}), 403)
    kiem(
        tt.post(
            "/admin/catalog/import",
            {
                "dry_run": False,
                "items": [{"name": "Sách CS2", "copies": [{"barcode": "CS2-IMP-1", "campus_code": "CS2"}]}],
            },
        ),
        403,
    )
    kiem(tt.get(f"/admin/print-jobs?campus_id={cs2}"), 403)
    kiem(tt.get(f"/admin/print-refunds?campus_id={cs2}"), 403)


def test_4_thu_hoi_quyen_va_reset_2fa_qua_http_api() -> None:
    mt = dung_moi_truong()
    t_tt = mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    tt, qt = mt.api(t_tt), mt.api(t_qt)
    tt_id = str(db.one("SELECT id FROM app_user WHERE email = 'thuthu.cs1@truong.edu.vn'")["id"])  # type: ignore[index]

    # Token đang dùng tốt
    kiem(tt.get("/admin/readers?q=anh"), 200)

    # Admin thu hồi quyền nhân sự qua DELETE /admin/staff/{id} → token cũ chết ngay lập tức
    kiem(qt.delete(f"/admin/staff/{tt_id}"), 200)
    assert kiem(tt.get("/admin/readers?q=anh"), 401).json()["code"] == "TOKEN_INVALID"

    # Admin gán lại vai trò nhân sự + đăng nhập lại, sau đó reset 2FA qua API → token cũ chết ngay lập tức
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    kiem(qt.put(f"/admin/staff/{tt_id}", {"role": "LIBRARIAN", "campus_ids": [cs1]}), 200)
    t_tt2 = mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    kiem(mt.api(t_tt2).get("/admin/readers?q=anh"), 200)
    kiem(qt.delete(f"/admin/staff/{tt_id}/mfa"), 200)
    assert kiem(mt.api(t_tt2).get("/admin/readers?q=anh"), 401).json()["code"] == "TOKEN_INVALID"


def test_5_callback_dao_thu_tu() -> None:
    mt = dung_moi_truong()
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    sv, nb = mt.api(t_sv), mt.noi_bo()
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    f = tai_file(mt, t_sv, 4, "cb.pdf")
    q_body = {"file_id": f["id"], "campus_id": cs1, "copies": 1, "paper_size": "A4", "color": "COLOR", "duplex": False}

    # Case A: succeeded → release → failed đến muộn: giữ nguyên RELEASED, không hoàn tiền
    q1 = kiem(sv.post("/print-jobs/quote", q_body), 200).json()
    j1 = kiem(sv.post("/print-jobs", {"quote_id": q1["quote_id"]}, idem="n5-cb-1"), 201).json()
    ref1 = j1["payment"]["payment_ref"]
    kiem(
        nb.post(
            f"/internal/payments/print-jobs/{j1['id']}/succeeded", {"payment_ref": ref1, "amount": j1["amount_held"]}
        ),
        200,
    )
    kiem(sv.post("/print-jobs/release", {"printer_qr": "SLP1.CS1-T1-01"}, idem="n5-cb-1r"), 200)
    r_late = kiem(nb.post(f"/internal/payments/print-jobs/{j1['id']}/failed", {"payment_ref": ref1}), 200).json()
    assert r_late["status"] == "RELEASED"
    assert not mt.be2.refunds

    # Case B: failed trước → succeeded đến muộn: tự động hoàn toàn bộ tiền đã nhận
    q2 = kiem(sv.post("/print-jobs/quote", q_body), 200).json()
    j2 = kiem(sv.post("/print-jobs", {"quote_id": q2["quote_id"]}, idem="n5-cb-2"), 201).json()
    ref2 = j2["payment"]["payment_ref"]
    kiem(nb.post(f"/internal/payments/print-jobs/{j2['id']}/failed", {"payment_ref": ref2}), 200)
    kiem(
        nb.post(
            f"/internal/payments/print-jobs/{j2['id']}/succeeded", {"payment_ref": ref2, "amount": j2["amount_held"]}
        ),
        200,
    )
    assert any(r["paymentRef"] == ref2 and r["amount"] == j2["amount_held"] for r in mt.be2.refunds)


def test_6_hoan_tien_dong_thoi_khong_vuot_han_muc_30_ngay(monkeypatch: pytest.MonkeyPatch) -> None:
    mt = dung_moi_truong()
    monkeypatch.setattr(settings, "REFUND_MAX_COUNT_PER_READER_30D", 1)
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    t_tt = mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    sv, tt, nb = mt.api(t_sv), mt.api(t_tt), mt.noi_bo()
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    f = tai_file(mt, t_sv, 2, "rf.pdf")

    job_ids: list[str] = []
    for idx in range(2):
        q = kiem(
            sv.post(
                "/print-jobs/quote",
                {
                    "file_id": f["id"],
                    "campus_id": cs1,
                    "copies": 1,
                    "paper_size": "A4",
                    "color": "COLOR",
                    "duplex": False,
                },
            ),
            200,
        ).json()
        j = kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem=f"n5-rf-{idx}"), 201).json()
        ref = j["payment"]["payment_ref"]
        kiem(
            nb.post(
                f"/internal/payments/print-jobs/{j['id']}/succeeded", {"payment_ref": ref, "amount": j["amount_held"]}
            ),
            200,
        )
        kiem(
            sv.post(
                "/print-jobs/release", {"printer_qr": "SLP1.CS1-T1-01", "job_ids": [j["id"]]}, idem=f"n5-rfr-{idx}"
            ),
            200,
        )
        kiem(
            nb.post(
                "/internal/print-jobs/events",
                {
                    "events": [
                        {
                            "event_id": f"n5-ev-rf-{idx}",
                            "job_id": j["id"],
                            "printer_id": "prn-cs1-t1-01",
                            "event_type": "JAM",
                            "sheets": 1,
                            "occurred_at": datetime.now(UTC).isoformat(),
                        }
                    ]
                },
            ),
            200,
        )
        job_ids.append(j["id"])

    # Gửi đồng thời 2 yêu cầu hoàn tiền cho 2 lệnh khác nhau của cùng 1 bạn đọc khi hạn mức chỉ cho phép 1 lần
    with ThreadPoolExecutor(max_workers=2) as ex:
        r1, r2 = list(ex.map(lambda jid: tt.post(f"/admin/print-jobs/{jid}/refunds", {"reason": "Kẹt giấy"}), job_ids))

    assert sorted([r1.status_code, r2.status_code]) == [201, 422]
    failed = r1 if r1.status_code == 422 else r2
    assert failed.json()["code"] == "NEEDS_ADMIN_READER_LIMIT"


def test_7_phien_nhan_su_het_han_tuyet_doi_12_gio() -> None:
    mt = dung_moi_truong()
    t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    claims = giai_token(t_qt)
    old_since = int(bay_gio().timestamp()) - 12 * 3600 - 10

    # Access token có staff_since > 12h phải bị chặn 401 TOKEN_INVALID dù chữ ký & exp còn hạn
    expired_access = ky_token({**claims, "typ": "access", "staff_since": old_since}, timedelta(minutes=10))
    assert kiem(mt.api(expired_access).get("/admin/staff"), 401).json()["code"] == "TOKEN_INVALID"

    # Refresh token có staff_since > 12h cũng bị chặn 401 TOKEN_INVALID
    expired_refresh = ky_token({**claims, "typ": "refresh", "staff_since": old_since}, timedelta(minutes=10))
    assert (
        kiem(mt.client.post("/auth/refresh", json={"refresh_token": expired_refresh}), 401).json()["code"]
        == "TOKEN_INVALID"
    )

    # Xác minh 2FA lại từ phiên đã qua 2FA không được gia hạn mốc staff_since gốc
    st = mt.totp["quantri@truong.edu.vn"]
    step = max(buoc_hien_tai(), st["last"] + 1)
    st["last"] = step
    re_verified = kiem(
        mt.api(t_qt).post("/auth/mfa/verify", {"code": ma_tai_buoc(st["secret"], step)}),
        200,
    ).json()
    assert giai_token(re_verified["access_token"])["staff_since"] == claims["staff_since"]
