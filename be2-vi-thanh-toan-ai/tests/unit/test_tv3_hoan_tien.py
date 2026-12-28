from __future__ import annotations

import pytest

from app.bang_gia_so_cai.api.vi_so_cai_routes import _chan_vi_pilot
from app.cong_thanh_toan.domain.quy_tac_hoan_tien import (
    DuLieuHoanTien,
    kiem_tra_hoan_tien,
    kiem_tra_so_tien_hoan_luy_ke,
)
from app.core.config import settings
from app.core.loi import AppError


def _mau(**overrides) -> DuLieuHoanTien:
    base = {
        "job_status": "COMPLETED",
        "job_user_id": "sv-01",
        "amount_captured": 20000,
        "da_hoan": False,
        "co_log_loi": True,
        "so_tien_de_nghi": 10000,
        "nguoi_de_nghi": "staff-01",
        "nguoi_duyet_la_quan_tri": False,
        "so_lan_hoan_30_ngay": 0,
        "tong_hoan_30_ngay": 0,
        "han_muc_so_lan": 3,
        "han_muc_so_tien": 100000,
    }
    base.update(overrides)
    return DuLieuHoanTien(**base)


@pytest.mark.parametrize(
    ("da_tt", "da_hoan", "moi", "expected"),
    [
        (20000, 0, 20000, None),
        (20000, 15000, 5000, None),
        (20000, 15000, 5001, "REFUND_EXCEEDS_PAYMENT"),
        (20000, 20000, 1, "REFUND_EXCEEDS_PAYMENT"),
        (20000, 0, 0, "INVALID_REFUND_AMOUNT"),
        (20000, 0, -5000, "INVALID_REFUND_AMOUNT"),
    ],
)
def test_kiem_tra_so_tien_hoan_luy_ke(da_tt: int, da_hoan: int, moi: int, expected: str | None) -> None:
    assert kiem_tra_so_tien_hoan_luy_ke(da_thanh_toan=da_tt, da_hoan_truoc_do=da_hoan, so_tien_moi=moi) == expected


def test_chan_vi_pilot_tra_403_wallet_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "PAYMENT_MODE", "PER_JOB")
    with pytest.raises(AppError) as exc:
        _chan_vi_pilot()
    assert exc.value.status == 403
    assert exc.value.code == "WALLET_DISABLED"


def test_chan_vi_khong_phai_pilot_tra_501(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "PAYMENT_MODE", "WALLET")
    with pytest.raises(AppError) as exc:
        _chan_vi_pilot()
    assert exc.value.status == 501
    assert exc.value.code == "NOT_IMPLEMENTED"


@pytest.mark.parametrize("status", ["COMPLETED", "PARTIAL"])
def test_hop_le_khi_co_log_loi_va_trong_han_muc(status: str) -> None:
    assert kiem_tra_hoan_tien(_mau(job_status=status)) == {"ok": True, "reasons": [], "can_admin": False}


def test_chan_cac_loi_nghiep_vu_chinh() -> None:
    assert "JOB_NOT_FINISHED" in kiem_tra_hoan_tien(_mau(job_status="HELD"))["reasons"]
    assert "REFUND_ALREADY_DONE" in kiem_tra_hoan_tien(_mau(da_hoan=True))["reasons"]
    assert "REFUND_EXCEEDS_JOB" in kiem_tra_hoan_tien(_mau(so_tien_de_nghi=25000))["reasons"]
    assert "SELF_REFUND" in kiem_tra_hoan_tien(_mau(job_user_id="staff-01"))["reasons"]
    assert "INVALID_REFUND_AMOUNT" in kiem_tra_hoan_tien(_mau(so_tien_de_nghi=0))["reasons"]


def test_thieu_log_loi_va_vuot_han_muc_30_ngay() -> None:
    kq_thu_thu = kiem_tra_hoan_tien(
        _mau(co_log_loi=False, so_lan_hoan_30_ngay=3, tong_hoan_30_ngay=95000, so_tien_de_nghi=10000)
    )
    assert kq_thu_thu["ok"] is False
    assert kq_thu_thu["can_admin"] is True
    assert set(kq_thu_thu["reasons"]) == {"NEEDS_ADMIN_NO_ERROR_LOG", "NEEDS_ADMIN_READER_LIMIT"}

    kq_admin = kiem_tra_hoan_tien(
        _mau(
            co_log_loi=False,
            so_lan_hoan_30_ngay=3,
            tong_hoan_30_ngay=95000,
            so_tien_de_nghi=10000,
            nguoi_duyet_la_quan_tri=True,
        )
    )
    assert kq_admin == {"ok": True, "reasons": [], "can_admin": True}
