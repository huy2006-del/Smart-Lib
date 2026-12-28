"""Tính tờ, ranh giới miễn phí, trừ theo số tờ thực in, hoàn tiền, xử lý file, mạng thư viện, cấu hình đã chốt."""

from __future__ import annotations

import base64
import io
import re
from dataclasses import replace
from typing import Any

import pytest
from pypdf import PdfWriter

from app.core.config import Settings
from app.core.loi import AppError
from app.core.mang import kiem_tra_danh_sach_cidr, kiem_tra_mang_thu_vien
from app.in_an.domain.quy_tac_hoan_tien import DuLieuHoanTien, kiem_tra_hoan_tien
from app.in_an.domain.tinh_to import chia_mien_phi, dem_trang_chon, duoc_chuyen, sinh_ma_lenh, tinh_so_to, tinh_tien_tru
from app.in_an.domain.xu_ly_tep import LoiXuLyTep, nhan_dien_loai, xu_ly_tep


def test_khoang_trang() -> None:
    assert dem_trang_chon("", 12) == 12
    assert dem_trang_chon("1-3,5", 12) == 4
    assert dem_trang_chon("1-3, 2-4", 12) == 4
    for sai in ("5-13", "abc"):
        with pytest.raises(ValueError):
            dem_trang_chon(sai, 12)


def test_hai_mat_lam_tron_len() -> None:
    assert tinh_so_to(12, 1, True) == 6
    assert tinh_so_to(5, 2, True) == 6
    assert tinh_so_to(5, 2, False) == 10


def test_ranh_gioi_mien_phi() -> None:
    assert chia_mien_phi(5, 3, True) == {"free": 3, "paid": 2}
    assert chia_mien_phi(5, 3, False) == {"free": 0, "paid": 5}
    assert chia_mien_phi(2, 3, True) == {"free": 2, "paid": 0}


def test_tru_theo_so_to_thuc_in() -> None:
    assert tinh_tien_tru(6, 3, 500, 1500) == {"free_used": 3, "paid_printed": 3, "amount": 1500}
    assert tinh_tien_tru(4, 3, 500, 1500) == {"free_used": 3, "paid_printed": 1, "amount": 500}
    assert tinh_tien_tru(2, 3, 500, 1500) == {"free_used": 2, "paid_printed": 0, "amount": 0}
    assert tinh_tien_tru(10, 0, 500, 1500)["amount"] == 1500


def test_trang_thai_lenh() -> None:
    assert not duoc_chuyen("EXPIRED", "RELEASED")
    assert duoc_chuyen("HELD", "RELEASED")
    assert re.fullmatch(r"P-[2-9A-Z]{5}", sinh_ma_lenh())


# ----- Hoàn tiền in lỗi -----

HT = DuLieuHoanTien(
    job_status="PARTIAL",
    job_user_id="sv",
    amount_captured=5000,
    da_hoan=False,
    co_log_loi=True,
    so_tien_de_nghi=5000,
    nguoi_de_nghi="thu-thu",
    nguoi_duyet_la_quan_tri=False,
    so_lan_hoan_30_ngay=0,
    tong_hoan_30_ngay=0,
    han_muc_so_lan=3,
    han_muc_so_tien=50_000,
)


def test_hoan_tien_thu_thu_tu_hoan_duoc() -> None:
    assert kiem_tra_hoan_tien(HT) == {"ok": True, "reasons": [], "can_admin": False}


def test_hoan_tien_mot_lan_khong_vuot_khong_tu_hoan() -> None:
    assert "REFUND_ALREADY_DONE" in kiem_tra_hoan_tien(replace(HT, da_hoan=True))["reasons"]
    assert "REFUND_EXCEEDS_JOB" in kiem_tra_hoan_tien(replace(HT, so_tien_de_nghi=5001))["reasons"]
    assert "SELF_REFUND" in kiem_tra_hoan_tien(replace(HT, nguoi_de_nghi="sv"))["reasons"]
    assert kiem_tra_hoan_tien(replace(HT, da_hoan=True, nguoi_duyet_la_quan_tri=True))["ok"] is False


def test_hoan_tien_can_quan_tri() -> None:
    assert kiem_tra_hoan_tien(replace(HT, co_log_loi=False, job_status="COMPLETED"))["reasons"] == [
        "NEEDS_ADMIN_NO_ERROR_LOG"
    ]
    assert kiem_tra_hoan_tien(replace(HT, so_lan_hoan_30_ngay=3))["reasons"] == ["NEEDS_ADMIN_READER_LIMIT"]
    assert kiem_tra_hoan_tien(replace(HT, tong_hoan_30_ngay=46_000))["reasons"] == ["NEEDS_ADMIN_READER_LIMIT"]
    assert kiem_tra_hoan_tien(replace(HT, so_lan_hoan_30_ngay=3, nguoi_duyet_la_quan_tri=True))["ok"] is True


def test_lenh_chua_in_xong_chua_hoan() -> None:
    assert "JOB_NOT_FINISHED" in kiem_tra_hoan_tien(replace(HT, job_status="HELD"))["reasons"]


# ----- Đường ống xử lý file -----

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)


def _pdf(n: int) -> bytes:
    w = PdfWriter()
    for _ in range(n):
        w.add_blank_page(width=595, height=842)
    b = io.BytesIO()
    w.write(b)
    return b.getvalue()


def test_nhan_dien_loai_theo_byte_dau() -> None:
    assert nhan_dien_loai(_pdf(1)) == "pdf"
    assert nhan_dien_loai(PNG) == "png"
    assert nhan_dien_loai(b"hello") is None


def test_pdf_dem_trang() -> None:
    _, pages, scan = xu_ly_tep(_pdf(7), "application/pdf")
    assert (pages, scan) == (7, "SKIPPED")


def test_anh_sang_pdf_mot_trang() -> None:
    assert xu_ly_tep(PNG, "image/png")[1] == 1


def test_khai_bao_sai_loai_bi_tu_choi() -> None:
    with pytest.raises(LoiXuLyTep) as e:
        xu_ly_tep(PNG, "application/pdf")
    assert e.value.reason == "FILE_TYPE_MISMATCH"


def test_word_chua_cau_hinh_libreoffice() -> None:
    import zipfile

    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", "<document/>")
    with pytest.raises(LoiXuLyTep) as e:
        xu_ly_tep(b.getvalue(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    assert e.value.reason == "CONVERTER_NOT_CONFIGURED"


# ----- Mạng thư viện -----


class _DbGia:
    def __init__(self, nets: list[str] | None) -> None:
        self.nets = nets

    def one(self, *_: Any, **__: Any) -> dict[str, Any] | None:
        return None if self.nets is None else {"self_service_networks": self.nets}


def test_trong_dai_wifi_thu_vien_cho_qua() -> None:
    kiem_tra_mang_thu_vien(_DbGia(["10.20.0.0/16", "113.161.50.7/32"]), "cs", "10.20.3.4")  # type: ignore[arg-type]
    kiem_tra_mang_thu_vien(_DbGia(["113.161.50.7/32"]), "cs", "::ffff:113.161.50.7")  # type: ignore[arg-type]
    kiem_tra_mang_thu_vien(_DbGia([]), "cs", "1.2.3.4")  # type: ignore[arg-type]  # chưa cấu hình: không giới hạn


def test_ngoai_dai_bi_chan() -> None:
    with pytest.raises(AppError) as e:
        kiem_tra_mang_thu_vien(_DbGia(["10.20.0.0/16"]), "cs", "113.161.1.1")  # type: ignore[arg-type]
    assert e.value.code == "OUTSIDE_LIBRARY_NETWORK"


def test_dai_wifi_rieng_tung_co_so() -> None:
    kiem_tra_danh_sach_cidr(["10.20.0.0/16", "113.161.50.7"], [{"code": "CS2", "nets": ["10.30.0.0/16"]}])
    for sai in (["10.20.0.0/33"], ["abc"]):
        with pytest.raises(AppError) as e:
            kiem_tra_danh_sach_cidr(sai, [])
        assert e.value.code == "INVALID_CIDR"
    for trung in (["10.20.5.0/24"], ["10.0.0.0/8"]):
        with pytest.raises(AppError) as e:
            kiem_tra_danh_sach_cidr(trung, [{"code": "CS1", "nets": ["10.20.0.0/16"]}])
        assert e.value.code == "NETWORK_OVERLAP"


# ----- Cấu hình đã chốt 16/12/2026 -----


def test_mac_dinh_da_chot(monkeypatch: pytest.MonkeyPatch) -> None:
    for k in (
        "FREE_SHEETS_GROUPS",
        "FREE_SHEETS_ONLY_A4_BW",
        "FREE_SHEETS_PER_MONTH",
        "REFUND_MAX_AMOUNT_PER_READER_30D",
        "REFUND_MAX_COUNT_PER_READER_30D",
        "PRINT_JOB_HOLD_HOURS",
        "INCIDENT_DEFAULT_HOURS",
        "PAYMENT_MODE",
    ):
        monkeypatch.delenv(k, raising=False)
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.FREE_SHEETS_PER_MONTH == 3
    assert set(s.FREE_SHEETS_GROUPS) == {"STUDENT", "LECTURER", "STAFF"}  # mọi bạn đọc
    assert s.FREE_SHEETS_ONLY_A4_BW is False  # cả màu và A3
    assert s.REFUND_MAX_AMOUNT_PER_READER_30D == 100_000
    assert s.REFUND_MAX_COUNT_PER_READER_30D == 3
    assert s.PRINT_JOB_HOLD_HOURS == 24  # lệnh in chờ 24 giờ
    assert s.INCIDENT_DEFAULT_HOURS == 1  # chế độ sự cố tự tắt sau 1 giờ
    assert s.PAYMENT_MODE == "PER_JOB"
