"""Unit test cho phần Người 3 (kiểm sâu DOCX, ClamAV/S3 production, EXIF/gộp ảnh) và Người 2 (ILS CUSTOM/REST)."""

from __future__ import annotations

import io
import zipfile
from typing import Any

import httpx
import pytest
from PIL import Image
from pypdf import PdfReader

from app.chung import phu_thuoc
from app.core.config import settings
from app.in_an.domain.xu_ly_tep import (
    LoiXuLyTep,
    anh_sang_pdf,
    dem_trang_pdf,
    gop_anh_sang_pdf,
    kiem_tra_docx,
    xu_ly_tep,
)
from app.thu_vien.data.tich_hop.phan_mem_rieng import PhanMemRiengAdapter
from app.thu_vien.data.tich_hop.rest import RestAdapter
from app.thu_vien.data.tich_hop.thu_vien_ngoai import ThuVienNgoaiLoi

DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _zip_bytes(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for k, v in entries.items():
            zf.writestr(k, v)
    return buf.getvalue()


def _jpeg_with_exif(width: int, height: int, orientation: int) -> bytes:
    img = Image.new("RGB", (width, height), color=(20, 120, 200))
    exif = img.getexif()
    exif[274] = orientation  # EXIF Orientation tag (6 = xoay 90 độ theo chiều kim đồng hồ)
    out = io.BytesIO()
    img.save(out, format="JPEG", exif=exif)
    return out.getvalue()


# ----- Người 3: Kiểm sâu DOCX, ClamAV/S3 production, EXIF & gộp ảnh -----


def test_kiem_sau_docx_chan_file_gia_va_xxe() -> None:
    # Giả chữ ký ZIP
    with pytest.raises(LoiXuLyTep) as e1:
        xu_ly_tep(b"PK\x03\x04not-a-zip", DOCX_MIME)
    assert e1.value.reason == "FILE_CORRUPTED"

    # ZIP hợp lệ nhưng thiếu word/document.xml
    with pytest.raises(LoiXuLyTep) as e2:
        kiem_tra_docx(_zip_bytes({"[Content_Types].xml": b"<Types/>"}))
    assert e2.value.reason == "FILE_CORRUPTED"

    # XML chứa DOCTYPE / ENTITY (XXE)
    with pytest.raises(LoiXuLyTep) as e3:
        kiem_tra_docx(
            _zip_bytes(
                {
                    "[Content_Types].xml": b"<Types/>",
                    "word/document.xml": b"<!DOCTYPE foo [<!ENTITY x 'y'>]><doc/>",
                }
            )
        )
    assert e3.value.reason == "FILE_CORRUPTED"

    # XML hỏng cú pháp
    with pytest.raises(LoiXuLyTep) as e4:
        kiem_tra_docx(_zip_bytes({"[Content_Types].xml": b"<Types/>", "word/document.xml": b"<doc>"}))
    assert e4.value.reason == "FILE_CORRUPTED"


def test_clamav_bat_buoc_o_production() -> None:
    png = _jpeg_with_exif(100, 50, 1)
    with pytest.raises(LoiXuLyTep) as e:
        xu_ly_tep(png, "image/jpeg", clamav_host="", bat_buoc_quet=True)
    assert e.value.reason == "SCAN_UNAVAILABLE"

    # Cấu hình ClamAV nhưng kết nối thất bại
    with pytest.raises(LoiXuLyTep) as e2:
        xu_ly_tep(png, "image/jpeg", clamav_host="127.0.0.1", clamav_port=1, bat_buoc_quet=True)
    assert e2.value.reason == "SCAN_UNAVAILABLE"


def test_s3_bat_buoc_o_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "STORAGE_MODE", "memory")
    with pytest.raises(RuntimeError, match="STORAGE_MODE=s3"):
        phu_thuoc._kho()


def test_xoay_anh_theo_exif_va_gop_nhieu_anh() -> None:
    # Ảnh gốc ngang 400x200 nhưng EXIF orientation=6 (xoay 90° thành dọc 200x400)
    portrait_by_exif = _jpeg_with_exif(400, 200, orientation=6)
    pdf_single = anh_sang_pdf(portrait_by_exif)
    page = PdfReader(io.BytesIO(pdf_single)).pages[0]
    assert float(page.mediabox.height) > float(page.mediabox.width)

    # Gộp 3 ảnh ra PDF 3 trang, trang 1 dọc (EXIF=6), trang 2 ngang (EXIF=1), trang 3 dọc
    landscape = _jpeg_with_exif(400, 200, orientation=1)
    portrait = _jpeg_with_exif(200, 400, orientation=1)
    merged = gop_anh_sang_pdf([portrait_by_exif, landscape, portrait])
    assert dem_trang_pdf(merged) == 3
    reader = PdfReader(io.BytesIO(merged))
    assert float(reader.pages[0].mediabox.height) > float(reader.pages[0].mediabox.width)
    assert float(reader.pages[1].mediabox.width) > float(reader.pages[1].mediabox.height)
    assert float(reader.pages[2].mediabox.height) > float(reader.pages[2].mediabox.width)


# ----- Người 2: Adapter phần mềm thư viện riêng (CUSTOM) và REST -----


def test_phan_mem_rieng_sau_ham(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[tuple[str, str, Any]] = []

    def fake_request(
        method: str, url: str, *, json: Any = None, headers: Any = None, timeout: int = 8
    ) -> httpx.Response:
        calls.append((method, url, json))
        assert headers["Authorization"] == "Bearer secret-tok"
        if url.endswith("/v1/loans"):
            return httpx.Response(
                200, json={"ok": True, "due_date": "2027-02-01", "title_name": "Sách A", "external_ref": "EXT-1"}
            )
        if url.endswith("/v1/returns"):
            return httpx.Response(200, json={"ok": True})
        if url.endswith("/v1/renewals"):
            return httpx.Response(200, json={"ok": True, "due_date": "2027-02-15"})
        if "/v1/copies/" in url:
            return httpx.Response(200, json={"found": True, "title_name": "Sách A", "circulation_status": "AVAILABLE"})
        if url.endswith("/payments"):
            return httpx.Response(200, json={"ok": True})
        if "/v1/patrons/" in url:
            return httpx.Response(200, json={"valid": True, "blocked": False, "fee_amount": 15000})
        return httpx.Response(500)

    monkeypatch.setattr(httpx, "request", fake_request)
    a = PhanMemRiengAdapter("http://ils.local", "secret-tok")

    r_muon = a.muon("22510423", "BC01")
    assert (r_muon.ok, r_muon.due_date, r_muon.external_ref) == (True, "2027-02-01", "EXT-1")
    assert a.tra("BC01").ok is True
    assert a.gia_han("22510423", "BC01").due_date == "2027-02-15"
    assert a.ban_sach("BC01").found is True
    bd = a.ban_doc("22510423")
    assert (bd.valid, bd.blocked, bd.fee_amount) == (True, False, 15000)
    assert a.ghi_nhan_tra_phi("22510423", 15000, "tx-1").ok is True
    assert len(calls) == 6

    # Lỗi 5xx phải ném ThuVienNgoaiLoi
    monkeypatch.setattr(httpx, "request", lambda *a, **k: httpx.Response(503))
    with pytest.raises(ThuVienNgoaiLoi):
        a.muon("22510423", "BC01")


def test_rest_adapter_doc_external_ref(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        httpx,
        "request",
        lambda *a, **k: httpx.Response(200, json={"ok": True, "dueDate": "2027-03-01", "externalRef": "REST-99"}),
    )
    a = RestAdapter("http://rest-ils.local", "tok")
    r = a.muon("22510423", "BC02")
    assert (r.ok, r.due_date, r.external_ref) == (True, "2027-03-01", "REST-99")
