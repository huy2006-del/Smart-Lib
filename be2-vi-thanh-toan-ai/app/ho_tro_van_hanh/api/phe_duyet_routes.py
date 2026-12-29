"""API Phê duyệt chung SQ-07 (UC-34, UC-43, TV1)."""

from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field

from app.core.bao_mat import AuthUser, CallerContext, IpClient, can_vai_tro, dich_vu_hoac_vai_tro
from app.ho_tro_van_hanh.domain import phe_duyet_service

router = APIRouter(prefix="/approvals", tags=["04 Phê duyệt chung (TV1)"])


class TaoDeXuatReq(BaseModel):
    actionType: str = Field(min_length=2, max_length=80)
    targetRef: str = Field(min_length=2, max_length=200)
    reason: str = Field(min_length=3, max_length=1000)
    amount: int | None = Field(default=None, ge=0)
    campusId: uuid.UUID | None = None
    proposerId: uuid.UUID | None = None
    payload: dict[str, Any] | None = None


class QuyetDinhReq(BaseModel):
    decision: Literal["APPROVED", "REJECTED"]
    note: str | None = Field(default=None, max_length=1000)
    reviewerId: uuid.UUID | None = None
    reviewerRole: Literal["ADMIN", "ACCOUNTANT", "LIBRARIAN", "SUPPORT_L2"] | None = None


class HuyDeXuatReq(BaseModel):
    note: str | None = Field(default=None, max_length=500)


@router.post("", status_code=201, summary="UC-34 Tạo đề xuất cần phê duyệt (Nhân sự + 2FA hoặc Service)")
def tao_de_xuat(
    body: TaoDeXuatReq,
    req: Request,
    ip: IpClient,
    caller: CallerContext = dich_vu_hoac_vai_tro("LIBRARIAN", "ACCOUNTANT", "SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    return phe_duyet_service.tao_de_xuat(
        action_type=body.actionType,
        target_ref=body.targetRef,
        reason=body.reason,
        amount=body.amount,
        campus_id=str(body.campusId) if body.campusId else None,
        payload=body.payload,
        proposer_id_override=str(body.proposerId) if body.proposerId else None,
        user=caller.user,
        is_internal_service=caller.is_internal_service,
        request_id=getattr(req.state, "request_id", None),
        ip=ip,
    )


@router.get("", summary="UC-34/43 Danh sách đề xuất (Thủ thư chỉ thấy của mình; Admin/Kế toán thấy tất cả)")
def danh_sach(
    u: AuthUser = can_vai_tro("LIBRARIAN", "ACCOUNTANT", "SUPPORT_L2", "ADMIN"),
    status: Literal["PENDING", "APPROVED", "REJECTED", "CANCELLED"] | None = None,
    actionType: str | None = None,
    proposerId: uuid.UUID | None = None,
    campusId: uuid.UUID | None = None,
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    return phe_duyet_service.danh_sach_de_xuat(
        user=u,
        status=status,
        action_type=actionType,
        proposer_id=str(proposerId) if proposerId else None,
        campus_id=str(campusId) if campusId else None,
        page=page,
        page_size=pageSize,
    )


@router.get("/{approval_id}", summary="Chi tiết một yêu cầu phê duyệt")
def chi_tiet(
    approval_id: uuid.UUID,
    caller: CallerContext = dich_vu_hoac_vai_tro("LIBRARIAN", "ACCOUNTANT", "SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    return phe_duyet_service.chi_tiet_de_xuat(
        str(approval_id),
        user=caller.user,
        is_internal_service=caller.is_internal_service,
    )


@router.post("/{approval_id}/decision", summary="UC-43 & SQ-07 Duyệt / Từ chối đề xuất (chặn tự duyệt 403)")
def quyet_dinh(
    approval_id: uuid.UUID,
    body: QuyetDinhReq,
    req: Request,
    ip: IpClient,
    caller: CallerContext = dich_vu_hoac_vai_tro("ADMIN", "ACCOUNTANT"),
) -> dict[str, Any]:
    return phe_duyet_service.quyet_dinh_de_xuat(
        str(approval_id),
        decision=body.decision,
        note=body.note,
        reviewer_id_override=str(body.reviewerId) if body.reviewerId else None,
        reviewer_role_override=body.reviewerRole,
        user=caller.user,
        is_internal_service=caller.is_internal_service,
        request_id=getattr(req.state, "request_id", None),
        ip=ip,
    )


@router.post("/{approval_id}/retry-execution", summary="SQ-07 Chạy lại callback cho đề xuất APPROVED bị lỗi mạng")
def thu_lai(
    approval_id: uuid.UUID,
    req: Request,
    ip: IpClient,
    caller: CallerContext = dich_vu_hoac_vai_tro("ADMIN", "ACCOUNTANT"),
) -> dict[str, Any]:
    return phe_duyet_service.thu_lai_thuc_thi(
        str(approval_id),
        user=caller.user,
        is_internal_service=caller.is_internal_service,
        request_id=getattr(req.state, "request_id", None),
        ip=ip,
    )


@router.post("/{approval_id}/cancel", summary="Hủy đề xuất đang ở trạng thái PENDING")
def huy(
    approval_id: uuid.UUID,
    body: HuyDeXuatReq,
    req: Request,
    ip: IpClient,
    u: AuthUser = can_vai_tro("LIBRARIAN", "ACCOUNTANT", "SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    return phe_duyet_service.huy_de_xuat(
        str(approval_id),
        note=body.note,
        user=u,
        request_id=getattr(req.state, "request_id", None),
        ip=ip,
    )
