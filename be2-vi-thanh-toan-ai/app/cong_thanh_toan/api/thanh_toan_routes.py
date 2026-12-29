"""API Tạo phiếu thanh toán MoMo/VietQR (TV2 sở hữu — bản chạy thật khớp hợp đồng BE 1)."""

from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.bao_mat import AuthUser, can_vai_tro, dich_vu
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.config import settings
from app.core.db import db
from app.core.thoi_gian import bay_gio, cong_phut

router = APIRouter(prefix="/payments", tags=["02 Cổng thanh toán (TV2)"])


class TaoThanhToanReq(BaseModel):
    userId: uuid.UUID
    refType: Literal["PRINT_JOB", "FINE"]
    refId: uuid.UUID
    amount: int = Field(gt=0)
    description: str = Field(default="Thanh toán Smart-Lib", max_length=300)
    provider: Literal["MOMO", "VIETQR"] = "MOMO"


@router.post(
    "",
    status_code=201,
    dependencies=[Depends(dich_vu)],
    summary="UC-13/17 Tạo phiếu thanh toán cho lệnh in hoặc khoản phạt (khớp BE 1 http.py)",
)
def tao_thanh_toan(body: TaoThanhToanReq, req: Request, idem_key: IdemKey) -> JSONResponse:
    def _tao() -> dict[str, Any]:
        pay_id = uuid.uuid4()
        pay_ref = str(pay_id)
        job_id = str(body.refId) if body.refType == "PRINT_JOB" else None
        fine_id = str(body.refId) if body.refType == "FINE" else None
        expires_at = cong_phut(bay_gio(), settings.PAYMENT_EXPIRE_MINUTES)

        db.exec(
            """INSERT INTO payment (
                   id, job_id, fine_id, user_id, provider, amount, status, idempotency_key, provider_ref
               )
               VALUES (
                   CAST(:id AS uuid), CAST(:job_id AS uuid), CAST(:fine_id AS uuid), CAST(:user_id AS uuid),
                   :provider, :amount, 'PENDING', :idem, :pref
               )""",
            {
                "id": pay_ref,
                "job_id": job_id,
                "fine_id": fine_id,
                "user_id": str(body.userId),
                "provider": body.provider,
                "amount": body.amount,
                "idem": idem_key,
                "pref": f"pay_{pay_ref[:12]}",
            },
        )
        pay_url = (
            f"https://test-payment.momo.vn/pay/{pay_ref}"
            if body.provider == "MOMO"
            else f"https://img.vietqr.io/image/smartlib-{pay_ref}.png"
        )
        return {
            "paymentRef": pay_ref,
            "payUrl": pay_url,
            "qrContent": f"00020101021238570010A000000727SMARTLIB{body.amount}",
            "expiresAt": expires_at.isoformat(),
        }

    return chay_mot_lan(req, "payment-create", idem_key, _tao, status=201)


@router.get("", summary="Tra cứu giao dịch thanh toán (ACCOUNTANT / ADMIN + 2FA)")
def danh_sach_thanh_toan(_: AuthUser = can_vai_tro("ACCOUNTANT", "ADMIN")) -> list[dict[str, Any]]:
    return db.many(
        """SELECT id::text AS paymentRef, job_id::text AS jobId, fine_id::text AS fineId,
                  user_id::text AS userId, provider, amount, status,
                  provider_ref AS providerRef, created_at AS createdAt
           FROM payment
           ORDER BY created_at DESC
           LIMIT 100"""
    )
