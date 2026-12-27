"""API Hoàn tiền & Đối soát (TV3 sở hữu — bản chạy thật khớp hợp đồng BE 1 `hoan_tien`)."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.bao_mat import AuthUser, can_vai_tro, dich_vu
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.db import db
from app.core.loi import AppError

router = APIRouter(tags=["02 Hoàn tiền & Đối soát (TV3)"])


class HoanTienNoiBoReq(BaseModel):
    amount: int = Field(gt=0)
    reason: str = Field(min_length=3, max_length=500)


@router.post(
    "/payments/{payment_ref}/refunds",
    status_code=201,
    dependencies=[Depends(dich_vu)],
    summary="BR-07 Hoàn tiền tự động/nội bộ cho giao dịch (khớp BE 1 http.py, chống trùng Idempotency-Key)",
)
def hoan_tien_noi_bo(
    payment_ref: uuid.UUID,
    body: HoanTienNoiBoReq,
    req: Request,
    idem_key: IdemKey,
) -> JSONResponse:
    def _hoan() -> dict[str, str]:
        pay = db.one("SELECT id, amount, status FROM payment WHERE id = CAST(:id AS uuid)", {"id": str(payment_ref)})
        if not pay:
            raise AppError(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch thanh toán")
        if body.amount > int(pay["amount"]):
            raise AppError(422, "REFUND_EXCEEDS_PAYMENT", "Số tiền hoàn vượt quá số tiền giao dịch")

        ref_id = str(uuid.uuid4())
        db.exec(
            """INSERT INTO refund (id, payment_id, amount, status, reason)
               VALUES (CAST(:rid AS uuid), CAST(:pid AS uuid), :amt, 'COMPLETED', :reason)""",
            {"rid": ref_id, "pid": str(payment_ref), "amt": body.amount, "reason": body.reason},
        )
        db.exec(
            """INSERT INTO ledger_entry (refund_id, payment_id, idempotency_key, amount, entry_type)
               VALUES (CAST(:rid AS uuid), CAST(:pid AS uuid), :idem, :amt, 'REFUND_OUT')""",
            {
                "rid": ref_id,
                "pid": str(payment_ref),
                "idem": f"refund:{idem_key}",
                "amt": -body.amount,
            },
        )
        return {"refundRef": ref_id}

    return chay_mot_lan(req, f"payment-refund:{payment_ref}", idem_key, _hoan, status=201)


@router.get("/refunds", summary="Danh sách giao dịch hoàn tiền (ACCOUNTANT / LIBRARIAN / ADMIN + 2FA)")
def danh_sach_hoan_tien(_: AuthUser = can_vai_tro("ACCOUNTANT", "LIBRARIAN", "ADMIN")) -> list[dict[str, Any]]:
    return db.many(
        """SELECT id::text AS refundRef, payment_id::text AS paymentRef, approval_id::text AS approvalId,
                  amount, status, reason, created_at AS createdAt
           FROM refund
           ORDER BY created_at DESC
           LIMIT 100"""
    )
