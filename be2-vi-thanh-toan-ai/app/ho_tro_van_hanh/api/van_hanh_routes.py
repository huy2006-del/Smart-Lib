"""API nội bộ quyền dữ liệu cá nhân (UC-22, UC-49) và tác vụ nền dọn dữ liệu (JOB-06) — TV1."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.chung import du_lieu_ca_nhan
from app.core.bao_mat import CallerContext, dich_vu, dich_vu_hoac_vai_tro

router = APIRouter(prefix="/internal", tags=["04 Dữ liệu cá nhân & JOB-06 (TV1)"])


class AnDanhReq(BaseModel):
    actorId: str | None = None
    reason: str = Field(default="UC-49 approved deletion", min_length=3, max_length=500)


@router.get(
    "/users/{user_id}/privacy-export",
    dependencies=[Depends(dich_vu)],
    summary="UC-22 Xuất toàn bộ dữ liệu cá nhân của bạn đọc lưu tại BE 2",
)
def xuat_du_lieu(user_id: uuid.UUID) -> dict[str, Any]:
    return du_lieu_ca_nhan.xuat_du_lieu_ban_doc(str(user_id))


@router.post(
    "/users/{user_id}/anonymize",
    dependencies=[Depends(dich_vu)],
    summary="UC-49 Ẩn danh dữ liệu cá nhân tại BE 2 (vẫn giữ sổ cái ledger_entry 10 năm)",
)
def an_danh(user_id: uuid.UUID, body: AnDanhReq, req: Request) -> dict[str, Any]:
    return du_lieu_ca_nhan.an_danh_ban_doc(
        str(user_id),
        actor_id=body.actorId,
        reason=body.reason,
        request_id=getattr(req.state, "request_id", None),
    )


@router.post(
    "/jobs/retention/run",
    summary="JOB-06 Chạy tay tác vụ ẩn danh & dọn dữ liệu quá hạn (Service hoặc ADMIN + 2FA)",
)
def chay_job06(
    req: Request,
    _: CallerContext = dich_vu_hoac_vai_tro("ADMIN"),
) -> dict[str, Any]:
    return du_lieu_ca_nhan.chay_job06(request_id=getattr(req.state, "request_id", None))
