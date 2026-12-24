"""E2E test cho phần Người 3 (Hiếu) và Người 2 (Lộc) đã hoàn thiện."""

from __future__ import annotations

import io
from typing import Any

import httpx
import pytest
from PIL import Image

from app.chung.phu_thuoc import ctx
from app.core.config import settings
from app.core.db import db
from app.in_an.domain import tep_in
from app.lich import _jobs_khac
from app.thu_vien.data.tich_hop import dat_thu_vien_ngoai
from app.thu_vien.data.tich_hop.thu_vien_ngoai import (
    KetQuaLuuThong,
    ThongTinBanDocNgoai,
    ThongTinBanSachNgoai,
)
from app.thu_vien.domain import nhac_han
from tests.e2e.ho_tro import dung_moi_truong, kiem, pdf, tai_file

pytestmark = pytest.mark.db


def _png_bytes(w: int, h: int) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (w, h), color=(10, 80, 160)).save(out, format="PNG")
    return out.getvalue()


# ===================== Phần Người 3 (Hiếu) =====================


def test_hieu_gop_anh_va_google_drive(monkeypatch: pytest.MonkeyPatch) -> None:
    mt = dung_moi_truong()
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    sv = mt.api(t_sv)
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)

    # 1. Tải 2 ảnh lên rồi gọi POST /print-files/merge-images
    fids: list[str] = []
    for idx, dims in enumerate([(200, 300), (300, 200)]):
        buf = _png_bytes(*dims)
        init = kiem(
            sv.post(
                "/print-files", {"original_name": f"img{idx}.png", "content_type": "image/png", "size_bytes": len(buf)}
            ),
            201,
        ).json()
        key = init["upload_url"].split("/dev-storage/")[1]
        kiem(mt.client.put(f"/dev-storage/{key}", content=buf, headers={"content-type": "image/png"}), 200)
        fids.append(init["file_id"])

    merged = kiem(
        sv.post("/print-files/merge-images", {"file_ids": fids, "original_name": "ba-trang.pdf"}),
        201,
    ).json()
    assert merged["status"] == "READY"
    assert merged["page_count"] == 2
    assert merged["source"] == "CAMERA"

    # 2. Nhập file Google Docs từ Google Drive (mock httpx.get)
    sample_pdf = pdf(4)

    def fake_get(url: str, *, params: Any = None, headers: Any = None, timeout: int = 15) -> httpx.Response:
        if url.endswith("/export"):
            return httpx.Response(200, content=sample_pdf)
        return httpx.Response(
            200,
            json={"id": "drv-123", "name": "BaoCaoSlide", "mimeType": "application/vnd.google-apps.presentation"},
        )

    monkeypatch.setattr(httpx, "get", fake_get)
    drv = kiem(
        sv.post("/print-files/google-drive", {"drive_file_id": "drv-123", "access_token": "ya29.fake"}),
        201,
    ).json()
    assert drv["status"] == "READY"
    assert drv["page_count"] == 4
    assert drv["source"] == "GOOGLE_DRIVE"


def test_hieu_xoa_file_thu_lai_va_giu_reject_reason_va_quote_stale(monkeypatch: pytest.MonkeyPatch) -> None:
    mt = dung_moi_truong()
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    sv, qt = mt.api(t_sv), mt.api(t_qt)
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]

    # 1. File sai định dạng bị REJECTED nhưng chủ file vẫn đọc được reject_reason
    bad = b"not-a-pdf"
    init = kiem(
        sv.post(
            "/print-files", {"original_name": "gia.pdf", "content_type": "application/pdf", "size_bytes": len(bad)}
        ),
        201,
    ).json()
    key = init["upload_url"].split("/dev-storage/")[1]
    kiem(mt.client.put(f"/dev-storage/{key}", content=bad, headers={"content-type": "application/pdf"}), 200)
    tep_in.xu_ly(init["file_id"])
    # Đặt sang PROCESSING để xu_ly chạy thật
    db.exec("UPDATE print_file SET status = 'PROCESSING' WHERE id = :id", {"id": init["file_id"]})
    tep_in.xu_ly(init["file_id"])
    detail = kiem(sv.get(f"/print-files/{init['file_id']}"), 200).json()
    assert detail["status"] == "REJECTED"
    assert detail["reject_reason"] == "FILE_TYPE_MISMATCH"

    # 2. Xóa vật lý lỗi → KHÔNG đánh dấu deleted_at, lần sau thử lại thành công mới đánh dấu
    f_ok = tai_file(mt, t_sv, 2, "xoa.pdf")
    row = db.one("SELECT * FROM print_file WHERE id = :id", {"id": f_ok["id"]})
    assert row is not None
    orig_xoa = ctx.kho.xoa
    monkeypatch.setattr(ctx.kho, "xoa", lambda _: (_ for _ in ()).throw(RuntimeError("S3 lỗi")))
    assert tep_in.xoa_vat_ly(row) is False
    assert db.one("SELECT deleted_at FROM print_file WHERE id = :id", {"id": f_ok["id"]})["deleted_at"] is None  # type: ignore[index]
    monkeypatch.setattr(ctx.kho, "xoa", orig_xoa)
    assert tep_in.xoa_vat_ly(row) is True
    assert db.one("SELECT deleted_at FROM print_file WHERE id = :id", {"id": f_ok["id"]})["deleted_at"] is not None  # type: ignore[index]

    # 3. Header upload khi STORAGE_MODE=s3 phải có x-amz-server-side-encryption: AES256
    monkeypatch.setattr(settings, "STORAGE_MODE", "s3")
    s3_init = kiem(
        sv.post("/print-files", {"original_name": "s3.pdf", "content_type": "application/pdf", "size_bytes": 100}),
        201,
    ).json()
    assert s3_init["upload_headers"]["x-amz-server-side-encryption"] == "AES256"
    monkeypatch.setattr(settings, "STORAGE_MODE", "memory")

    # 4. QUOTE_STALE khi bật chế độ sự cố SAU lúc báo giá
    f2 = tai_file(mt, t_sv, 2, "q.pdf")
    q = kiem(
        sv.post(
            "/print-jobs/quote",
            {"file_id": f2["id"], "campus_id": cs1, "copies": 1, "paper_size": "A4", "color": "COLOR", "duplex": False},
        ),
        200,
    ).json()
    kiem(qt.post("/admin/incidents", {"scope": "CAMPUS", "campus_id": cs1, "reason": "Lỗi cổng"}), 201)
    r_stale = kiem(sv.post("/print-jobs", {"quote_id": q["quote_id"]}, idem="n5-stale-1"), 409)
    assert r_stale.json()["code"] == "QUOTE_STALE"


# ===================== Phần Người 2 (Lộc) =====================


def test_loc_tim_sach_khong_dau_chinh_sach_va_xung_dot_offline() -> None:
    mt = dung_moi_truong()
    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    t_tt = mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
    sv, tt, qt = mt.api(t_sv), mt.api(t_tt), mt.api(t_qt)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]

    # 1. Tìm sách không dấu
    r1 = kiem(sv.get("/titles?q=hoc may"), 200).json()
    assert any(x["name"] == "Học máy cơ bản" for x in r1["items"])
    r2 = kiem(sv.get("/titles?q=giai thuat"), 200).json()
    assert any("giải thuật" in x["name"].lower() for x in r2["items"])

    # 2. Chính sách mượn: ngày kết thúc phải sau ngày bắt đầu
    bad_pol = {
        "user_group": "STUDENT",
        "material_type": "BOOK",
        "max_items": 5,
        "loan_days": 30,
        "max_renewals": 1,
        "renew_days": 15,
        "fine_per_day": 1000,
        "effective_from": "2028-05-10",
        "effective_to": "2028-05-01",
    }
    assert kiem(qt.post("/admin/loan-policies", bad_pol), 422).json()["code"] == "INVALID_DATE_RANGE"

    # 3. Xung đột offline không cho ghi đè lần xử lý trước
    tx = [
        {
            "client_txn_id": "off-dup-0001",
            "type": "BORROW",
            "reader": "KHONG-TON-TAI",
            "barcode": "0100500000",
            "occurred_at": "2026-12-20T10:00:00+07:00",
        }
    ]
    kiem(tt.post("/counter/sync", {"campus_id": cs1, "transactions": tx}), 201)
    conflicts = kiem(tt.get(f"/counter/conflicts?campus_id={cs1}"), 200).json()
    cid = conflicts[0]["id"]
    kiem(tt.post(f"/counter/conflicts/{cid}/resolve", {"resolution": "Đã kiểm tra lần 1"}), 201)
    assert (
        kiem(tt.post(f"/counter/conflicts/{cid}/resolve", {"resolution": "Ghi đè lần 2"}), 409).json()["code"]
        == "CONFLICT_ALREADY_RESOLVED"
    )


def test_loc_nhac_han_07h_va_chi_ghi_log_khi_gui_thanh_cong(monkeypatch: pytest.MonkeyPatch) -> None:
    mt = dung_moi_truong()
    # 1. Kiểm tra lịch chạy 07:00
    job = next(j for j in _jobs_khac() if j["id"] == "nhac-han")
    assert (job["hour"], job["minute"]) == (7, 0)

    t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
    sv = mt.api(t_sv)
    kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
    cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    kiem(sv.post("/loans", {"barcode": "0100500000", "campus_id": cs1}, idem="n5-nh-1"), 201)
    db.exec("UPDATE loan SET due_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 2")

    # 2. Giả lập đẩy thông báo lỗi → KHÔNG được ghi notification_log, lượt sau gửi lại được
    orig_gui = ctx.thong_bao.gui
    monkeypatch.setattr(ctx.thong_bao, "gui", lambda _: (_ for _ in ()).throw(RuntimeError("FCM sập")))
    assert nhac_han.chay()["sent"] == 0
    assert db.one("SELECT count(*) AS n FROM notification_log")["n"] == 0  # type: ignore[index]

    monkeypatch.setattr(ctx.thong_bao, "gui", orig_gui)
    assert nhac_han.chay()["sent"] == 1
    assert db.one("SELECT count(*) AS n FROM notification_log")["n"] == 1  # type: ignore[index]
    assert nhac_han.chay()["sent"] == 0  # không gửi trùng


def test_loc_ils_external_ref_tra_kiem_co_so_chan_chuyen_ke_va_phat_vi_waived(monkeypatch: pytest.MonkeyPatch) -> None:
    class IlsGia:
        mode = "CUSTOM"

        def __init__(self) -> None:
            self.tra_calls = 0
            self.da_thu: list[dict[str, Any]] = []

        def muon(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
            return KetQuaLuuThong(ok=True, due_date="2027-02-20", title_name="Sách ILS", external_ref="EXT-LOAN-77")

        def tra(self, barcode: str) -> KetQuaLuuThong:
            self.tra_calls += 1
            return KetQuaLuuThong(ok=True)

        def gia_han(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
            return KetQuaLuuThong(ok=True, due_date="2027-03-01")

        def ban_sach(self, barcode: str) -> ThongTinBanSachNgoai:
            return ThongTinBanSachNgoai(found=True, title_name="Sách ILS")

        def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai:
            return ThongTinBanDocNgoai(valid=True, blocked=False, fee_amount=8000)

        def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
            self.da_thu.append({"patron": patron_id, "amount": amount, "txn_id": txn_id})
            return KetQuaLuuThong(ok=True)

    ils = IlsGia()
    mt = dung_moi_truong(ils)
    try:
        t_sv = mt.dang_nhap("anh.nm22@truong.edu.vn")
        t_tt = mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
        t_qt = mt.dang_nhap_nhan_su("quantri@truong.edu.vn")
        sv, tt, qt, nb = mt.api(t_sv), mt.api(t_tt), mt.api(t_qt), mt.noi_bo()
        kiem(sv.post("/me/consents", {"consent_version": settings.CONSENT_VERSION}), 201)
        cs1 = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
        cs2 = str(db.one("SELECT id FROM campus WHERE code = 'CS2'")["id"])  # type: ignore[index]

        # 1. loan.external_ref được ghi từ ILS
        lo = kiem(sv.post("/loans", {"barcode": "ILS-EXT-1", "campus_id": cs1}, idem="n5-ils-1"), 201).json()["loan"]
        assert lo["external_ref"] == "EXT-LOAN-77"

        # 2. Trả sai cơ sở bị chặn TRƯỚC khi gọi ILS.tra()
        assert (
            kiem(sv.post("/returns", {"barcode": "ILS-EXT-1", "campus_id": cs2}, idem="n5-ils-2"), 409).json()["code"]
            == "WRONG_CAMPUS"
        )
        assert ils.tra_calls == 0

        # 3. Chuyển kệ và nhập danh mục bị chặn 409 MANAGED_BY_ILS
        cp_id = str(db.one("SELECT id FROM copy WHERE barcode = '0100500000'")["id"])  # type: ignore[index]
        assert (
            kiem(tt.c.patch(f"/admin/copies/{cp_id}/shelf", json={"shelf_code": "Z1"}, headers=tt.h), 409).json()[
                "code"
            ]
            == "MANAGED_BY_ILS"
        )
        assert (
            kiem(tt.post("/admin/catalog/import", {"dry_run": True, "items": []}), 409).json()["code"]
            == "MANAGED_BY_ILS"
        )

        # 4. Nhắc hạn khi bật ILS không tạo thêm khoản phạt OVERDUE song song với ILS_BALANCE
        db.exec(
            "UPDATE loan SET due_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 5 WHERE id = :id",
            {"id": lo["id"]},
        )
        assert nhac_han.chay()["fines_updated"] == 0
        assert db.one("SELECT count(*) AS n FROM fine WHERE fine_type = 'OVERDUE'")["n"] == 0  # type: ignore[index]

        # 5. Thanh toán phạt ILS_BALANCE bằng VÍ (WALLET) phải đồng bộ lại ILS (ils_sync -> DONE)
        monkeypatch.setattr(settings, "PAYMENT_MODE", "WALLET")
        fines = kiem(sv.get("/me/fines?status=UNPAID"), 200).json()
        assert len(fines) == 1 and fines[0]["fine_type"] == "ILS_BALANCE"
        paid = kiem(sv.post(f"/fines/{fines[0]['id']}/pay", idem="n5-ils-fine-w"), 201).json()
        assert paid["status"] == "PAID"
        assert db.one("SELECT ils_sync FROM fine WHERE id = :id", {"id": fines[0]["id"]})["ils_sync"] == "DONE"  # type: ignore[index]
        assert len(ils.da_thu) == 1

        # 6. Khoản phạt đã WAIVED nhưng vẫn nhận callback thu tiền → tự động hoàn tiền
        monkeypatch.setattr(settings, "PAYMENT_MODE", "PER_JOB")
        uid = sv.get("/me").json()["user"]["id"]
        f_w = db.one(
            "INSERT INTO fine (user_id, fine_type, amount, status) VALUES (:u, 'DAMAGED', 15000, 'UNPAID') RETURNING id",
            {"u": uid},
        )
        assert f_w is not None
        p_w = kiem(sv.post(f"/fines/{f_w['id']}/pay", idem="n5-waive-pay"), 201).json()
        ref_w = p_w["payment"]["payment_ref"]
        kiem(qt.post(f"/admin/fines/{f_w['id']}/waive", {"reason": "Miễn do lỗi hệ thống"}), 201)
        kiem(nb.post(f"/internal/payments/fines/{f_w['id']}/succeeded", {"payment_ref": ref_w, "amount": 15000}), 200)
        assert any(
            r["paymentRef"] == ref_w and r["reason"] == "FINE_WAIVED" and r["amount"] == 15000 for r in mt.be2.refunds
        )
    finally:
        dat_thu_vien_ngoai(None)
