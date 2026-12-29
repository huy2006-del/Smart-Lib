"""API Ví nội bộ (khóa ở pilot PER_JOB theo CON-03) và Sổ cái kế toán (TV3 sở hữu)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from app.core.bao_mat import AuthUser, can_vai_tro, dich_vu
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError

router = APIRouter(tags=["01 Ví & Sổ cái (TV3)"])


def _chan_vi_pilot() -> None:
    if settings.PAYMENT_MODE == "PER_JOB":
        raise AppError(
            403,
            "WALLET_DISABLED",
            "Ví nội bộ đang tắt ở chế độ pilot (PAYMENT_MODE=PER_JOB)",
        )
    raise AppError(501, "NOT_IMPLEMENTED", "Chức năng ví nội bộ sẽ triển khai sau giai đoạn pilot")


@router.post("/wallet/holds", dependencies=[Depends(dich_vu)], summary="CON-03 Giữ tiền ví (trả 403 khi PER_JOB)")
def giu_tien() -> None:
    _chan_vi_pilot()


@router.post(
    "/wallet/holds/{hold_ref}/capture",
    dependencies=[Depends(dich_vu)],
    summary="CON-03 Trừ tiền đã giữ (trả 403 khi PER_JOB)",
)
def tru_tien(hold_ref: str) -> None:
    _chan_vi_pilot()


@router.post(
    "/wallet/holds/{hold_ref}/release",
    dependencies=[Depends(dich_vu)],
    summary="CON-03 Nhả tiền đã giữ (trả 403 khi PER_JOB)",
)
def nha_tien(hold_ref: str) -> None:
    _chan_vi_pilot()


@router.post("/wallet/charges", dependencies=[Depends(dich_vu)], summary="CON-03 Thu phạt qua ví (trả 403 khi PER_JOB)")
def thu_phat() -> None:
    _chan_vi_pilot()


@router.get("/ledger", summary="Xem sổ cái kế toán append-only 10 năm (ACCOUNTANT / ADMIN + 2FA)")
def danh_sach_so_cai(
    _: AuthUser = can_vai_tro("ACCOUNTANT", "ADMIN"),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[dict[str, Any]]:
    return db.many(
        """SELECT id::text AS id, payment_id::text AS paymentId, refund_id::text AS refundId,
                  idempotency_key AS idempotencyKey, amount, entry_type AS entryType,
                  posted_at AS postedAt
           FROM ledger_entry
           ORDER BY posted_at DESC
           LIMIT :lim""",
        {"lim": limit},
    )
