"""API Phiếu hỗ trợ tầng 1–2 (TV5 sở hữu — bản chạy thật trên PostgreSQL cho demo Tuần 1)."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.bao_mat import AuthUser, NguoiDung, can_vai_tro
from app.core.db import db

router = APIRouter(prefix="/support-tickets", tags=["04 Phiếu hỗ trợ (TV5)"])


class TaoPhieuHoTroReq(BaseModel):
    jobId: uuid.UUID | None = None
    paymentId: uuid.UUID | None = None


@router.post("", status_code=201, summary="UC-19 Bạn đọc tạo phiếu hỗ trợ (TV5 mở rộng phân công/leo thang L2)")
def tao_phieu(body: TaoPhieuHoTroReq, u: NguoiDung) -> dict[str, Any]:
    row = db.one(
        """INSERT INTO support_ticket (user_id, job_id, payment_id, level, status)
           VALUES (CAST(:u AS uuid), CAST(:j AS uuid), CAST(:p AS uuid), 1, 'OPEN')
           RETURNING id::text AS id, user_id::text AS userId, job_id::text AS jobId,
                     payment_id::text AS paymentId, assignee_id::text AS assigneeId,
                     level, status, created_at AS createdAt""",
        {
            "u": u.id,
            "j": str(body.jobId) if body.jobId else None,
            "p": str(body.paymentId) if body.paymentId else None,
        },
    )
    assert row is not None
    return row


@router.get("", summary="Danh sách phiếu hỗ trợ (Nhân sự hỗ trợ/Thủ thư/Admin)")
def danh_sach_phieu(_: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2", "ADMIN")) -> list[dict[str, Any]]:
    return db.many(
        """SELECT id::text AS id, user_id::text AS userId, job_id::text AS jobId,
                  payment_id::text AS paymentId, assignee_id::text AS assigneeId,
                  level, status, created_at AS createdAt
           FROM support_ticket
           ORDER BY created_at DESC
           LIMIT 100"""
    )
