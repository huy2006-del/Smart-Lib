"""API Nhật ký kiểm toán (UC-48, TV1): nhận outbox chống trùng từ BE 1, tra cứu & cảnh báo bất thường."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.bao_mat import AuthUser, can_vai_tro, dich_vu
from app.ho_tro_van_hanh.domain import audit_service

router = APIRouter(prefix="/audit-logs", tags=["04 Nhật ký kiểm toán (TV1)"])


class GhiAuditReq(BaseModel):
    actorId: str | None = None
    staffId: str | None = None
    approvalId: str | None = None
    action: str = Field(min_length=1, max_length=120)
    targetRef: str | None = Field(default=None, max_length=200)
    targetType: str | None = Field(default=None, max_length=80)
    targetId: str | None = Field(default=None, max_length=120)
    before: Any = None
    after: Any = None
    ip: str | None = Field(default=None, max_length=100)
    sourceService: str | None = Field(default=None, max_length=40)


@router.post(
    "",
    status_code=201,
    dependencies=[Depends(dich_vu)],
    summary="Ghi nhật ký từ BE 1 (khớp audit.py + chống trùng Idempotency-Key)",
)
def ghi_audit(
    body: GhiAuditReq,
    req: Request,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> JSONResponse:
    rid = getattr(req.state, "request_id", None)
    record, replayed = audit_service.ghi_nhat_ky_co_meta(
        action=body.action,
        staff_id=body.staffId,
        actor_id=body.actorId,
        approval_id=body.approvalId,
        target_ref=body.targetRef,
        target_type=body.targetType,
        target_id=body.targetId,
        before=body.before,
        after=body.after,
        ip=body.ip,
        request_id=rid,
        idempotency_key=idempotency_key,
        source_service=body.sourceService or "BE1",
    )
    headers = {"Idempotent-Replayed": "true"} if replayed else {}
    return JSONResponse(jsonable_encoder(record), status_code=200 if replayed else 201, headers=headers)


@router.get("", summary="UC-48 Tra cứu nhật ký kiểm toán có lọc & phân trang (ADMIN + 2FA)")
def tra_cuu_audit(
    _: AuthUser = can_vai_tro("ADMIN"),
    action: str | None = None,
    staffId: uuid.UUID | None = None,
    approvalId: uuid.UUID | None = None,
    targetType: str | None = None,
    targetRef: str | None = None,
    sourceService: str | None = None,
    from_: Annotated[datetime | None, Query(alias="from")] = None,
    to: datetime | None = None,
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    return audit_service.danh_sach_nhat_ky(
        action=action,
        staff_id=str(staffId) if staffId else None,
        approval_id=str(approvalId) if approvalId else None,
        target_type=targetType,
        target_ref=targetRef,
        source_service=sourceService,
        tu_luc=from_,
        den_luc=to,
        page=page,
        page_size=pageSize,
    )


@router.get(
    "/alerts",
    summary="UC-48 Cảnh báo bất thường (hoàn tiền, tự duyệt, sai MFA, callback lỗi, Agent/máy in)",
)
def canh_bao(
    _: AuthUser = can_vai_tro("ADMIN"),
    windowHours: int = Query(default=24, ge=1, le=720),
    severity: Literal["HIGH", "MEDIUM", "LOW"] | None = None,
    alertType: str | None = None,
) -> dict[str, Any]:
    return audit_service.canh_bao_bat_thuong(
        window_hours=windowHours,
        severity=severity,
        alert_type=alertType,
    )


@router.get("/{audit_id}", summary="Chi tiết một bản ghi audit_log (ADMIN + 2FA)")
def chi_tiet_audit(audit_id: uuid.UUID, _: AuthUser = can_vai_tro("ADMIN")) -> dict[str, Any]:
    return audit_service.lay_nhat_ky_theo_id(str(audit_id))
