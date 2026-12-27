from __future__ import annotations

import pytest

from app.bang_gia_so_cai.api.bang_gia_routes import BaoGiaReq
from app.bang_gia_so_cai.domain import tinh_gia
from app.cong_thanh_toan.api.thanh_toan_routes import TaoThanhToanReq
from app.core.loi import AppError


def test_tao_bao_gia_tru_mien_phi_va_co_han() -> None:
    res = tinh_gia.tao_bao_gia(
        user_id="11111111-1111-4111-8111-111111111111",
        user_group="STUDENT",
        paper_size="A4",
        color="BW",
        duplex=True,
        paid_sheets=10,
        free_sheets=4,
    )
    assert res["unitPrice"] == 750
    assert res["billableSheets"] == 6
    assert res["amount"] == 4500
    assert res["snapshotId"]
    assert res["expiresAt"]


def test_tao_bao_gia_mien_phi_vuot_ve_khong() -> None:
    res = tinh_gia.tao_bao_gia(
        user_id="11111111-1111-4111-8111-111111111111",
        user_group="STUDENT",
        paper_size="A4",
        color="BW",
        duplex=False,
        paid_sheets=2,
        free_sheets=5,
    )
    assert res["billableSheets"] == 0
    assert res["amount"] == 0


def test_tao_bao_gia_so_to_am_loi() -> None:
    with pytest.raises(AppError):
        tinh_gia.tao_bao_gia(
            user_id="11111111-1111-4111-8111-111111111111",
            user_group="STUDENT",
            paper_size="A4",
            color="BW",
            duplex=False,
            paid_sheets=-1,
        )


def test_schema_bao_gia_va_thanh_toan() -> None:
    req_quote = BaoGiaReq(
        userId="11111111-1111-4111-8111-111111111111",
        userGroup="STUDENT",
        paperSize="A4",
        color="BW",
        duplex=False,
        freeSheets=2,
        paidSheets=5,
    )
    assert req_quote.freeSheets == 2

    req_pay = TaoThanhToanReq(
        userId="11111111-1111-4111-8111-111111111111",
        refType="PRINT_JOB",
        refId="22222222-2222-4222-8222-222222222222",
        amount=5000,
        provider="VIETQR",
    )
    assert req_pay.provider == "VIETQR"
