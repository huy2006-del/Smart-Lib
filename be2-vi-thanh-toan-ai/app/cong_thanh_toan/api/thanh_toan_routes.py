"""API Tạo phiếu thanh toán MoMo/VietQR & Thanh toán lại (TV2 sở hữu — UC-13/15/17)."""

from __future__ import annotations

import re
import uuid
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError

from app.core.bao_mat import (
    AuthUser,
    Bearer,
    CallerContext,
    IpClient,
    _doc_user,
    _kiem_tra_token_dich_vu,
    can_vai_tro,
    dich_vu,
    dich_vu_hoac_vai_tro,
)
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_co_quyen
from app.core.thoi_gian import bay_gio, cong_phut
from app.ho_tro_van_hanh.domain.audit_service import ghi_nhat_ky

router = APIRouter(prefix="/payments", tags=["02 Cổng thanh toán (TV2)"])

_VIETQR_BANK_BIN = "970436"
_VIETQR_ACCOUNT_NO = "SMARTLIB001"
_NON_ASCII_RE = re.compile(r"[^A-Za-z0-9 \-]")


class TaoThanhToanReq(BaseModel):
    userId: uuid.UUID
    refType: Literal["PRINT_JOB", "FINE"]
    refId: uuid.UUID
    amount: int = Field(gt=0)
    description: str = Field(default="Thanh toán Smart-Lib", max_length=300)
    provider: Literal["MOMO", "VIETQR"] = "MOMO"


class CapNhatTrangThaiThanhToanReq(BaseModel):
    status: Literal["SUCCESS", "FAILED", "EXPIRED"]
    providerRef: str | None = Field(default=None, max_length=120)


class ThanhToanLaiReq(BaseModel):
    provider: Literal["MOMO", "VIETQR"] | None = None


def _crc16_ccitt(data: bytes) -> str:
    """Tính CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) chuẩn EMVCo / VietQR."""
    crc = 0xFFFF
    for byte in data:
        crc ^= byte << 8
        for _ in range(8):
            if crc & 0x8000:
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF
            else:
                crc = (crc << 1) & 0xFFFF
    return f"{crc:04X}"


def _tlv(tag: str, value: str) -> str:
    return f"{tag}{len(value):02d}{value}"


def tao_vietqr_emvco(
    *,
    amount: int,
    payment_ref: str,
    description: str = "SMARTLIB",
    bank_bin: str = _VIETQR_BANK_BIN,
    account_no: str = _VIETQR_ACCOUNT_NO,
) -> str:
    """Tạo chuỗi VietQR chuẩn EMVCo TLV (000201010212...) kèm mã kiểm tra CRC16-CCITT."""
    beneficiary = _tlv("00", bank_bin) + _tlv("01", account_no)
    merchant_acct = _tlv("00", "A000000727") + _tlv("01", beneficiary) + _tlv("02", "QRIBFTTA")
    clean_desc = _NON_ASCII_RE.sub("", description).strip()[:16] or "SMARTLIB"
    purpose = f"{clean_desc} {payment_ref[:8]}"[:25]
    additional = _tlv("08", purpose)

    payload_no_crc = (
        _tlv("00", "01")
        + _tlv("01", "12")
        + _tlv("38", merchant_acct)
        + _tlv("53", "704")
        + _tlv("54", str(amount))
        + _tlv("58", "VN")
        + _tlv("62", additional)
        + "6304"
    )
    return payload_no_crc + _crc16_ccitt(payload_no_crc.encode("utf-8"))


def tao_thong_tin_cong_thanh_toan(
    *,
    provider: str,
    payment_ref: str,
    amount: int,
    description: str,
) -> tuple[str, str]:
    """Sinh (payUrl, qrContent) chuẩn MoMo / VietQR EMVCo."""
    qr_content = tao_vietqr_emvco(amount=amount, payment_ref=payment_ref, description=description)
    if provider == "MOMO":
        pay_url = f"https://test-payment.momo.vn/v2/gateway/pay?orderId={payment_ref}&amount={amount}"
    else:
        pay_url = (
            f"https://img.vietqr.io/image/{_VIETQR_BANK_BIN}-{_VIETQR_ACCOUNT_NO}-compact2.png"
            f"?amount={amount}&addInfo=SMARTLIB-{payment_ref[:8]}"
        )
    return pay_url, qr_content


def _lay_chi_tiet_thanh_toan(payment_ref: str) -> dict[str, Any] | None:
    return db.one(
        """SELECT id::text AS "paymentRef", job_id::text AS "jobId", fine_id::text AS "fineId",
                  user_id::text AS "userId", provider, amount, status,
                  provider_ref AS "providerRef", created_at AS "createdAt"
           FROM payment
           WHERE id = CAST(:id AS uuid)""",
        {"id": payment_ref},
    )


def _pg_code(err: IntegrityError) -> str | None:
    orig = getattr(err, "orig", None)
    if orig is None:
        return None
    return getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)


def _pg_constraint(err: IntegrityError) -> str | None:
    diag = getattr(getattr(err, "orig", None), "diag", None)
    return getattr(diag, "constraint_name", None)


def _nguoi_goi_thanh_toan_lai(
    req: Request,
    cred: Bearer,
    x_service_token: Annotated[str | None, Header(alias="X-Service-Token")] = None,
) -> CallerContext:
    """Cho phép BE 1 (X-Service-Token), nhân sự (ACCOUNTANT/LIBRARIAN/ADMIN + 2FA), hoặc bạn đọc tự thanh toán lại."""
    if x_service_token is not None:
        if not _kiem_tra_token_dich_vu(x_service_token):
            raise AppError(401, "UNAUTHORIZED", "Sai token dịch vụ (X-Service-Token)")
        return CallerContext(user=None, is_internal_service=True)

    u, chua_2fa = _doc_user(req, cred)
    if u.role is not None:
        if chua_2fa:
            raise AppError(401, "MFA_REQUIRED", "Tài khoản nhân sự cần xác thực hai lớp trước khi thao tác")
        if u.role not in {"ADMIN", "ACCOUNTANT", "LIBRARIAN"}:
            raise khong_co_quyen()
    return CallerContext(user=u, is_internal_service=False)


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
        pay_url, qr_content = tao_thong_tin_cong_thanh_toan(
            provider=body.provider,
            payment_ref=pay_ref,
            amount=body.amount,
            description=body.description,
        )
        return {
            "paymentRef": pay_ref,
            "payUrl": pay_url,
            "qrContent": qr_content,
            "expiresAt": expires_at.isoformat(),
        }

    return chay_mot_lan(req, "payment-create", idem_key, _tao, status=201)


@router.get("", summary="Tra cứu giao dịch thanh toán (ACCOUNTANT / ADMIN + 2FA)")
def danh_sach_thanh_toan(_: AuthUser = can_vai_tro("ACCOUNTANT", "ADMIN")) -> list[dict[str, Any]]:
    return db.many(
        """SELECT id::text AS "paymentRef", job_id::text AS "jobId", fine_id::text AS "fineId",
                  user_id::text AS "userId", provider, amount, status,
                  provider_ref AS "providerRef", created_at AS "createdAt"
           FROM payment
           ORDER BY created_at DESC
           LIMIT 100"""
    )


@router.get(
    "/{payment_ref}",
    summary="Xem chi tiết giao dịch thanh toán (BE 1 hoặc ACCOUNTANT / LIBRARIAN / ADMIN + 2FA)",
)
def chi_tiet_thanh_toan(
    payment_ref: uuid.UUID,
    _: CallerContext = dich_vu_hoac_vai_tro("ACCOUNTANT", "LIBRARIAN", "ADMIN"),
) -> dict[str, Any]:
    pay = _lay_chi_tiet_thanh_toan(str(payment_ref))
    if pay is None:
        raise AppError(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch thanh toán")
    return pay


@router.post(
    "/{payment_ref}/status",
    summary="Cập nhật trạng thái giao dịch nội bộ/sandbox (ghi sổ cái PAYMENT_IN khi SUCCESS)",
)
def cap_nhat_trang_thai_thanh_toan(
    payment_ref: uuid.UUID,
    body: CapNhatTrangThaiThanhToanReq,
    req: Request,
    ip: IpClient,
    caller: CallerContext = dich_vu_hoac_vai_tro("ADMIN", "ACCOUNTANT"),
) -> dict[str, Any]:
    pid = str(payment_ref)
    with db.atomic():
        pay = db.one(
            """SELECT id::text AS id, amount, status, provider_ref
               FROM payment
               WHERE id = CAST(:id AS uuid)
               FOR UPDATE""",
            {"id": pid},
        )
        if pay is None:
            raise AppError(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch thanh toán")

        old_status = str(pay["status"])
        if old_status == body.status:
            detail = _lay_chi_tiet_thanh_toan(pid)
            assert detail is not None
            return detail

        if old_status != "PENDING":
            raise AppError(
                409,
                "INVALID_PAYMENT_TRANSITION",
                f"Không thể chuyển trạng thái giao dịch từ {old_status} sang {body.status}",
            )

        db.exec(
            """UPDATE payment
               SET status = :st, provider_ref = COALESCE(:pref, provider_ref)
               WHERE id = CAST(:id AS uuid)""",
            {"id": pid, "st": body.status, "pref": body.providerRef},
        )

        if body.status == "SUCCESS":
            db.exec(
                """INSERT INTO ledger_entry (payment_id, idempotency_key, amount, entry_type)
                   VALUES (CAST(:pid AS uuid), :idem, :amt, 'PAYMENT_IN')
                   ON CONFLICT (idempotency_key) DO NOTHING""",
                {
                    "pid": pid,
                    "idem": f"payment-in:{pid}",
                    "amt": int(pay["amount"]),
                },
            )

        ghi_nhat_ky(
            action="PAYMENT_STATUS_UPDATED",
            staff_id=caller.user.id if caller.user else None,
            actor_id=caller.user.id if caller.user else "BE1",
            target_type="PAYMENT",
            target_id=pid,
            before={"status": old_status},
            after={"status": body.status, "providerRef": body.providerRef or pay["provider_ref"]},
            ip=ip,
            request_id=getattr(req.state, "request_id", None),
        )
        detail = _lay_chi_tiet_thanh_toan(pid)
        assert detail is not None
        return detail


@router.post(
    "/{payment_ref}/retry",
    status_code=201,
    summary="UC-15 Thanh toán lại giao dịch FAILED hoặc EXPIRED (chống trùng Idempotency-Key)",
)
def thanh_toan_lai(
    payment_ref: uuid.UUID,
    req: Request,
    idem_key: IdemKey,
    ip: IpClient,
    body: ThanhToanLaiReq | None = None,
    caller: CallerContext = Depends(_nguoi_goi_thanh_toan_lai),
) -> JSONResponse:
    old_ref = str(payment_ref)

    def _tao_lai() -> dict[str, Any]:
        old = db.one(
            """SELECT id::text AS id, job_id::text AS job_id, fine_id::text AS fine_id,
                      user_id::text AS user_id, provider, amount, status, created_at
               FROM payment
               WHERE id = CAST(:id AS uuid)
               FOR UPDATE""",
            {"id": old_ref},
        )
        if old is None:
            raise AppError(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch thanh toán")

        if not caller.is_internal_service and caller.user is not None and caller.user.role is None:
            if str(old["user_id"]) != caller.user.id:
                raise khong_co_quyen("Bạn chỉ có thể thanh toán lại giao dịch của chính mình")

        old_status = str(old["status"])
        if old_status == "SUCCESS":
            raise AppError(409, "PAYMENT_ALREADY_PAID", "Giao dịch đã thanh toán thành công")

        if old_status == "PENDING":
            if cong_phut(old["created_at"], settings.PAYMENT_EXPIRE_MINUTES) <= bay_gio():
                db.exec(
                    "UPDATE payment SET status = 'EXPIRED' WHERE id = CAST(:id AS uuid)",
                    {"id": old_ref},
                )
                old_status = "EXPIRED"
            else:
                raise AppError(
                    409,
                    "PAYMENT_STILL_PENDING",
                    "Giao dịch hiện vẫn đang chờ thanh toán và chưa hết hạn",
                )
        elif old_status not in ("FAILED", "EXPIRED"):
            raise AppError(
                409,
                "PAYMENT_NOT_RETRYABLE",
                f"Không thể thanh toán lại giao dịch ở trạng thái {old_status}",
            )

        new_pay_ref = str(uuid.uuid4())
        provider = body.provider if (body is not None and body.provider is not None) else str(old["provider"])
        amount = int(old["amount"])
        expires_at = cong_phut(bay_gio(), settings.PAYMENT_EXPIRE_MINUTES)

        try:
            db.exec(
                """INSERT INTO payment (
                       id, job_id, fine_id, user_id, provider, amount, status, idempotency_key, provider_ref
                   )
                   VALUES (
                       CAST(:id AS uuid), CAST(:job_id AS uuid), CAST(:fine_id AS uuid), CAST(:user_id AS uuid),
                       :provider, :amount, 'PENDING', :idem, :pref
                   )""",
                {
                    "id": new_pay_ref,
                    "job_id": old["job_id"],
                    "fine_id": old["fine_id"],
                    "user_id": old["user_id"],
                    "provider": provider,
                    "amount": amount,
                    "idem": f"retry:{idem_key}",
                    "pref": f"pay_{new_pay_ref[:12]}",
                },
            )
        except IntegrityError as err:
            if _pg_code(err) == "23505":
                constraint = _pg_constraint(err) or ""
                if "success" in constraint:
                    raise AppError(409, "PAYMENT_ALREADY_PAID", "Đối tượng đã có giao dịch thanh toán thành công")
                if "pending" in constraint:
                    raise AppError(409, "PAYMENT_STILL_PENDING", "Đối tượng đang có giao dịch chờ thanh toán")
            raise

        pay_url, qr_content = tao_thong_tin_cong_thanh_toan(
            provider=provider,
            payment_ref=new_pay_ref,
            amount=amount,
            description=f"SMARTLIB RETRY {new_pay_ref[:8]}",
        )
        ghi_nhat_ky(
            action="PAYMENT_RETRY",
            staff_id=caller.user.id if (caller.user and caller.user.role) else None,
            actor_id=caller.user.id if caller.user else "BE1",
            target_type="PAYMENT",
            target_id=new_pay_ref,
            before={"previousPaymentRef": old_ref, "previousStatus": old_status},
            after={"paymentRef": new_pay_ref, "provider": provider, "amount": amount},
            ip=ip,
            request_id=getattr(req.state, "request_id", None),
        )
        return {
            "paymentRef": new_pay_ref,
            "previousPaymentRef": old_ref,
            "provider": provider,
            "amount": amount,
            "payUrl": pay_url,
            "qrContent": qr_content,
            "expiresAt": expires_at.isoformat(),
        }

    return chay_mot_lan(req, f"payment-retry:{old_ref}", idem_key, _tao_lai, status=201)
