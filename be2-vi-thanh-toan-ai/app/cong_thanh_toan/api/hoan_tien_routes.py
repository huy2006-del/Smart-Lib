"""API Hoàn tiền & Đối soát (TV3 sở hữu — bản chạy thật khớp hợp đồng BE 1 `hoan_tien`, UC-33)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.chung.be1_client import be1_client
from app.chung.phe_duyet_registry import register_approval_handler
from app.cong_thanh_toan.domain.quy_tac_hoan_tien import (
    kiem_tra_so_tien_hoan_luy_ke,
    kiem_tra_vuot_han_muc_nhan_su,
)
from app.core.bao_mat import AuthUser, can_vai_tro, dich_vu, ip_client
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.db import db
from app.core.loi import AppError
from app.core.thoi_gian import bay_gio
from app.ho_tro_van_hanh.domain import audit_service, phe_duyet_service

router = APIRouter(tags=["02 Hoàn tiền & Đối soát (TV3)"])

_HARD_BLOCK_MESSAGES: dict[str, str] = {
    "JOB_NOT_FINISHED": "Lệnh in chưa hoàn tất nên không thể hoàn tiền",
    "REFUND_ALREADY_DONE": "Lệnh in này đã được hoàn tiền trước đó",
    "REFUND_EXCEEDS_JOB": "Số tiền hoàn vượt quá số tiền đã thu của lệnh in",
}


class _SelfRefundBlocked(Exception):
    def __init__(self, job_id: str | None = None) -> None:
        super().__init__("SELF_REFUND_FORBIDDEN")
        self.job_id = job_id


class HoanTienNoiBoReq(BaseModel):
    amount: int = Field(gt=0)
    reason: str = Field(min_length=3, max_length=500)


class HoanTienThuCongReq(BaseModel):
    paymentRef: uuid.UUID
    amount: int = Field(gt=0)
    reason: str = Field(min_length=3, max_length=500)
    jobId: uuid.UUID | None = None
    campusId: uuid.UUID | None = None


class TaoHanMucHoanReq(BaseModel):
    staffId: uuid.UUID
    perAction: int = Field(gt=0)
    perDay: int = Field(gt=0)
    validFrom: datetime | None = None


class CapNhatHanMucHoanReq(BaseModel):
    perAction: int | None = Field(default=None, gt=0)
    perDay: int | None = Field(default=None, gt=0)
    validFrom: datetime | None = None


@router.get(
    "/refund-limits",
    summary="Danh sách hạn mức hoàn tiền theo nhân sự (ADMIN / ACCOUNTANT + 2FA)",
)
def danh_sach_han_muc_hoan(
    staffId: uuid.UUID | None = None,
    _: AuthUser = can_vai_tro("ADMIN", "ACCOUNTANT"),
) -> list[dict[str, Any]]:
    if staffId is not None:
        return db.many(
            """SELECT id::text AS "id", staff_id::text AS "staffId",
                      per_action AS "perAction", per_day AS "perDay", valid_from AS "validFrom"
               FROM refund_limit
               WHERE staff_id = CAST(:sid AS uuid)
               ORDER BY valid_from DESC""",
            {"sid": str(staffId)},
        )
    return db.many(
        """SELECT id::text AS "id", staff_id::text AS "staffId",
                  per_action AS "perAction", per_day AS "perDay", valid_from AS "validFrom"
           FROM refund_limit
           ORDER BY valid_from DESC"""
    )


@router.post(
    "/refund-limits",
    status_code=201,
    summary="Tạo hạn mức hoàn tiền cho nhân sự (ADMIN / ACCOUNTANT + 2FA)",
)
def tao_han_muc_hoan(
    body: TaoHanMucHoanReq,
    req: Request,
    user: AuthUser = can_vai_tro("ADMIN", "ACCOUNTANT"),
) -> dict[str, Any]:
    if body.perDay < body.perAction:
        raise AppError(
            422,
            "INVALID_REFUND_LIMIT",
            "Hạn mức theo ngày (perDay) phải lớn hơn hoặc bằng hạn mức mỗi lần (perAction)",
        )
    valid_from = body.validFrom or bay_gio()
    rid = getattr(req.state, "request_id", None)
    ip = ip_client(req)

    with db.atomic():
        row = db.one(
            """INSERT INTO refund_limit (staff_id, per_action, per_day, valid_from)
               VALUES (CAST(:sid AS uuid), :pa, :pd, :vf)
               RETURNING id::text AS "id", staff_id::text AS "staffId",
                         per_action AS "perAction", per_day AS "perDay", valid_from AS "validFrom" """,
            {"sid": str(body.staffId), "pa": body.perAction, "pd": body.perDay, "vf": valid_from},
        )
        assert row is not None
        audit_service.ghi_nhat_ky(
            staff_id=user.id,
            action="REFUND_LIMIT_CREATED",
            target_ref=f"refund_limit:{row['id']}",
            target_type="refund_limit",
            target_id=row["id"],
            after=row,
            ip=ip,
            request_id=rid,
            source_service="BE2",
        )
        return row


@router.patch(
    "/refund-limits/{limit_id}",
    summary="Cập nhật hạn mức hoàn tiền (ADMIN / ACCOUNTANT + 2FA)",
)
def cap_nhat_han_muc_hoan(
    limit_id: uuid.UUID,
    body: CapNhatHanMucHoanReq,
    req: Request,
    user: AuthUser = can_vai_tro("ADMIN", "ACCOUNTANT"),
) -> dict[str, Any]:
    rid = getattr(req.state, "request_id", None)
    ip = ip_client(req)

    with db.atomic():
        existing = db.one(
            """SELECT id::text AS "id", staff_id::text AS "staffId",
                      per_action AS "perAction", per_day AS "perDay", valid_from AS "validFrom"
               FROM refund_limit
               WHERE id = CAST(:id AS uuid)
               FOR UPDATE""",
            {"id": str(limit_id)},
        )
        if not existing:
            raise AppError(404, "REFUND_LIMIT_NOT_FOUND", "Không tìm thấy cấu hình hạn mức hoàn tiền")

        new_per_action = body.perAction if body.perAction is not None else int(existing["perAction"])
        new_per_day = body.perDay if body.perDay is not None else int(existing["perDay"])
        new_valid_from = body.validFrom if body.validFrom is not None else existing["validFrom"]

        if new_per_day < new_per_action:
            raise AppError(
                422,
                "INVALID_REFUND_LIMIT",
                "Hạn mức theo ngày (perDay) phải lớn hơn hoặc bằng hạn mức mỗi lần (perAction)",
            )

        updated = db.one(
            """UPDATE refund_limit
               SET per_action = :pa, per_day = :pd, valid_from = :vf
               WHERE id = CAST(:id AS uuid)
               RETURNING id::text AS "id", staff_id::text AS "staffId",
                         per_action AS "perAction", per_day AS "perDay", valid_from AS "validFrom" """,
            {"id": str(limit_id), "pa": new_per_action, "pd": new_per_day, "vf": new_valid_from},
        )
        assert updated is not None
        audit_service.ghi_nhat_ky(
            staff_id=user.id,
            action="REFUND_LIMIT_UPDATED",
            target_ref=f"refund_limit:{updated['id']}",
            target_type="refund_limit",
            target_id=updated["id"],
            before=existing,
            after=updated,
            ip=ip,
            request_id=rid,
            source_service="BE2",
        )
        return updated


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
        pay = db.one(
            """SELECT id, amount, status
               FROM payment
               WHERE id = CAST(:id AS uuid)
               FOR UPDATE""",
            {"id": str(payment_ref)},
        )
        if not pay:
            raise AppError(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch thanh toán")

        tong_row = db.one(
            """SELECT COALESCE(SUM(amount), 0) AS total
               FROM refund
               WHERE payment_id = CAST(:pid AS uuid)
                 AND status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED')""",
            {"pid": str(payment_ref)},
        )
        da_hoan = int(tong_row["total"]) if tong_row else 0
        ma_loi = kiem_tra_so_tien_hoan_luy_ke(
            da_thanh_toan=int(pay["amount"]),
            da_hoan_truoc_do=da_hoan,
            so_tien_moi=body.amount,
        )
        if ma_loi:
            msg = (
                "Số tiền hoàn phải lớn hơn 0"
                if ma_loi == "INVALID_REFUND_AMOUNT"
                else "Số tiền hoàn vượt quá số tiền còn lại của giao dịch"
            )
            raise AppError(422, ma_loi, msg)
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


@router.post(
    "/refunds",
    status_code=201,
    summary="UC-33 Hoàn tiền thủ công theo hạn mức nhân sự & phê duyệt 2 lớp (LIBRARIAN / ACCOUNTANT / ADMIN + 2FA)",
)
def hoan_tien_thu_cong(
    body: HoanTienThuCongReq,
    req: Request,
    idem_key: IdemKey,
    user: AuthUser = can_vai_tro("LIBRARIAN", "ACCOUNTANT", "ADMIN"),
) -> JSONResponse:
    rid = getattr(req.state, "request_id", None)
    ip = ip_client(req)
    payment_ref = body.paymentRef

    def _hoan() -> dict[str, Any]:
        pay = db.one(
            """SELECT id, job_id, fine_id, user_id, amount, status
               FROM payment
               WHERE id = CAST(:id AS uuid)
               FOR UPDATE""",
            {"id": str(payment_ref)},
        )
        if not pay:
            raise AppError(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch thanh toán")

        job_id = str(body.jobId) if body.jobId else (str(pay["job_id"]) if pay["job_id"] else None)

        if pay["user_id"] and str(pay["user_id"]) == user.id:
            raise _SelfRefundBlocked(job_id=job_id)

        tong_row = db.one(
            """SELECT COALESCE(SUM(amount), 0) AS total
               FROM refund
               WHERE payment_id = CAST(:pid AS uuid)
                 AND status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED')""",
            {"pid": str(payment_ref)},
        )
        da_hoan = int(tong_row["total"]) if tong_row else 0
        ma_loi = kiem_tra_so_tien_hoan_luy_ke(
            da_thanh_toan=int(pay["amount"]),
            da_hoan_truoc_do=da_hoan,
            so_tien_moi=body.amount,
        )
        if ma_loi:
            msg = (
                "Số tiền hoàn phải lớn hơn 0"
                if ma_loi == "INVALID_REFUND_AMOUNT"
                else "Số tiền hoàn vượt quá số tiền còn lại của giao dịch"
            )
            raise AppError(422, ma_loi, msg)

        requires_admin = False
        if job_id:
            check = be1_client.check_print_job_refund(
                job_id,
                requested_by=user.id,
                amount=body.amount,
                request_id=rid,
            )
            reasons = list(check.get("reasons") or [])
            if "SELF_REFUND" in reasons:
                raise _SelfRefundBlocked(job_id=job_id)
            for reason_code, reason_msg in _HARD_BLOCK_MESSAGES.items():
                if reason_code in reasons:
                    raise AppError(422, reason_code, reason_msg)
            requires_admin = bool(check.get("requires_admin"))

        limit = db.one(
            """SELECT per_action, per_day
               FROM refund_limit
               WHERE staff_id = CAST(:sid AS uuid)
                 AND valid_from <= NOW()
               ORDER BY valid_from DESC
               LIMIT 1""",
            {"sid": user.id},
        )
        hom_nay_row = db.one(
            """SELECT COALESCE(SUM((after_data->>'amount')::numeric), 0) AS total
               FROM audit_log
               WHERE staff_id = CAST(:sid AS uuid)
                 AND action = 'REFUND_MANUAL_COMPLETED'
                 AND (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                     = (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date""",
            {"sid": user.id},
        )
        da_hoan_hom_nay = int(hom_nay_row["total"]) if hom_nay_row else 0
        over_limit = (
            kiem_tra_vuot_han_muc_nhan_su(
                so_tien_moi=body.amount,
                da_hoan_hom_nay=da_hoan_hom_nay,
                han_muc_moi_lan=int(limit["per_action"]),
                han_muc_ngay=int(limit["per_day"]),
            )
            if limit is not None
            else False
        )

        ref_id = str(uuid.uuid4())
        if over_limit or requires_admin:
            action_type = "REFUND_OVER_LIMIT" if over_limit else "REFUND_NO_ERROR_LOG"
            campus_id = str(body.campusId) if body.campusId else (user.campus_ids[0] if user.campus_ids else None)
            approval = phe_duyet_service.tao_de_xuat(
                action_type=action_type,
                target_ref=f"payment:{payment_ref}",
                reason=body.reason,
                amount=body.amount,
                campus_id=campus_id,
                payload={
                    "refundId": ref_id,
                    "paymentRef": str(payment_ref),
                    "jobId": job_id,
                    "amount": body.amount,
                    "reason": body.reason,
                    "requestedBy": user.id,
                },
                user=user,
                request_id=rid,
                ip=ip,
            )
            db.exec(
                """INSERT INTO refund (id, payment_id, approval_id, amount, status, reason)
                   VALUES (CAST(:rid AS uuid), CAST(:pid AS uuid), CAST(:aid AS uuid), :amt, 'PENDING', :reason)""",
                {
                    "rid": ref_id,
                    "pid": str(payment_ref),
                    "aid": approval["id"],
                    "amt": body.amount,
                    "reason": body.reason,
                },
            )
            audit_service.ghi_nhat_ky(
                staff_id=user.id,
                approval_id=approval["id"],
                action="REFUND_MANUAL_PENDING",
                target_ref=f"refund:{ref_id}",
                target_type="refund",
                target_id=ref_id,
                after={
                    "refundRef": ref_id,
                    "approvalId": approval["id"],
                    "amount": body.amount,
                    "actionType": action_type,
                },
                ip=ip,
                request_id=rid,
                source_service="BE2",
            )
            return {
                "refundRef": ref_id,
                "paymentRef": str(payment_ref),
                "amount": body.amount,
                "status": "PENDING",
                "approvalId": approval["id"],
                "requiresApproval": True,
                "actionType": action_type,
            }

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
                "idem": f"manual-refund:{idem_key}",
                "amt": -body.amount,
            },
        )
        if job_id:
            be1_client.record_print_job_refund(
                job_id,
                amount=body.amount,
                reason=body.reason,
                requested_by=user.id,
                approved_by=user.id,
                idempotency_key=f"manual-refund:{idem_key}",
                request_id=rid,
            )
        audit_service.ghi_nhat_ky(
            staff_id=user.id,
            action="REFUND_MANUAL_COMPLETED",
            target_ref=f"refund:{ref_id}",
            target_type="refund",
            target_id=ref_id,
            after={
                "refundRef": ref_id,
                "paymentRef": str(payment_ref),
                "amount": body.amount,
            },
            ip=ip,
            request_id=rid,
            source_service="BE2",
        )
        return {
            "refundRef": ref_id,
            "paymentRef": str(payment_ref),
            "amount": body.amount,
            "status": "COMPLETED",
            "approvalId": None,
            "requiresApproval": False,
        }

    try:
        return chay_mot_lan(req, "manual-refund", idem_key, _hoan, status=201)
    except _SelfRefundBlocked as exc:
        audit_service.ghi_nhat_ky(
            staff_id=user.id,
            action="SELF_REFUND_ATTEMPT",
            target_ref=f"payment:{payment_ref}",
            target_type="payment",
            target_id=str(payment_ref),
            after={"amount": body.amount, "jobId": exc.job_id, "reason": body.reason},
            ip=ip,
            request_id=rid,
            source_service="BE2",
        )
        raise AppError(403, "SELF_REFUND_FORBIDDEN", "Không được tự hoàn tiền cho giao dịch của chính mình")


@router.get("/refunds", summary="Danh sách giao dịch hoàn tiền (ACCOUNTANT / LIBRARIAN / ADMIN + 2FA)")
def danh_sach_hoan_tien(_: AuthUser = can_vai_tro("ACCOUNTANT", "LIBRARIAN", "ADMIN")) -> list[dict[str, Any]]:
    return db.many(
        """SELECT id::text AS refundRef, payment_id::text AS paymentRef, approval_id::text AS approvalId,
                  amount, status, reason, created_at AS createdAt
           FROM refund
           ORDER BY created_at DESC
           LIMIT 100"""
    )


def xu_ly_phe_duyet_hoan_tien(
    approval: dict[str, Any],
    reviewer_id: str | None = None,
    request_id: str | None = None,
) -> None:
    """Callback tự động hoàn tất bản ghi refund & sổ cái khi đề xuất REFUND_* được APPROVED."""
    approval_id = str(approval["id"])
    payload = approval.get("payload") or {}
    refund_id = payload.get("refundId")
    payment_ref = payload.get("paymentRef")
    job_id = payload.get("jobId")
    amount = int(payload.get("amount") or approval.get("amount") or 0)
    reason = str(payload.get("reason") or approval.get("reason") or "Approved refund")
    requested_by = str(payload.get("requestedBy") or approval["proposerId"])
    eff_reviewer_id = reviewer_id or (str(approval["reviewerId"]) if approval.get("reviewerId") else None)
    eff_request_id = request_id or approval.get("requestId")

    updated_refund = False
    with db.atomic():
        refund_row = db.one(
            """SELECT id::text AS id, payment_id::text AS payment_id, amount, status
               FROM refund
               WHERE approval_id = CAST(:aid AS uuid)
               FOR UPDATE""",
            {"aid": approval_id},
        )
        if refund_row is None and refund_id:
            refund_row = db.one(
                """SELECT id::text AS id, payment_id::text AS payment_id, amount, status
                   FROM refund
                   WHERE id = CAST(:rid AS uuid)
                   FOR UPDATE""",
                {"rid": str(refund_id)},
            )

        if refund_row is not None and refund_row["status"] != "COMPLETED":
            eff_refund_id = refund_row["id"]
            eff_payment_ref = str(payment_ref) if payment_ref else refund_row["payment_id"]
            eff_amount = amount or int(refund_row["amount"])
            db.exec(
                "UPDATE refund SET status = 'COMPLETED' WHERE id = CAST(:rid AS uuid)",
                {"rid": eff_refund_id},
            )
            db.exec(
                """INSERT INTO ledger_entry (refund_id, payment_id, idempotency_key, amount, entry_type)
                   VALUES (CAST(:rid AS uuid), CAST(:pid AS uuid), :idem, :amt, 'REFUND_OUT')
                   ON CONFLICT (idempotency_key) DO NOTHING""",
                {
                    "rid": eff_refund_id,
                    "pid": eff_payment_ref,
                    "idem": f"approval-refund:{approval_id}",
                    "amt": -eff_amount,
                },
            )
            updated_refund = True

    if job_id and (updated_refund or payload.get("notifyBe1Refund")):
        be1_client.record_print_job_refund(
            str(job_id),
            amount=amount,
            reason=reason,
            requested_by=requested_by,
            approved_by=eff_reviewer_id,
            idempotency_key=f"approval:{approval_id}",
            request_id=eff_request_id,
        )


def dang_ky_handlers_hoan_tien() -> None:
    register_approval_handler("REFUND_OVER_LIMIT", xu_ly_phe_duyet_hoan_tien)
    register_approval_handler("REFUND_NO_ERROR_LOG", xu_ly_phe_duyet_hoan_tien)


dang_ky_handlers_hoan_tien()
