"""Bảng phần 04 Hỗ trợ, Vận hành, Phê duyệt, Nhật ký kiểm toán & Hạ tầng chống trùng (5 bảng pilot + idempotency_record)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, Numeric, Text, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

from app.core.mau_bang import cot_tao_luc as _now
from app.core.mau_bang import cot_thoi_diem as _ts
from app.core.mau_bang import cot_uuid as _uuid


class ApprovalRequest(SQLModel, table=True):
    __tablename__ = "approval_request"

    id: uuid.UUID = _uuid()
    proposer_id: uuid.UUID = Field(nullable=False)
    reviewer_id: uuid.UUID | None = Field(default=None, nullable=True)
    action_type: str = Field(sa_column=Column(Text, nullable=False))
    target_ref: str = Field(sa_column=Column(Text, nullable=False))
    reason: str = Field(sa_column=Column(Text, nullable=False))
    amount: int | None = Field(default=None, sa_column=Column(Numeric(12, 0), nullable=True))
    status: str = Field(default="PENDING", sa_column=Column(Text, nullable=False, server_default="PENDING"))
    campus_id: uuid.UUID | None = Field(default=None, nullable=True)
    payload: dict[str, Any] | None = Field(default=None, sa_column=Column(JSONB, nullable=True))
    decision_note: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    decided_at: datetime | None = _ts(nullable=True)
    execution_status: str = Field(
        default="NOT_STARTED",
        sa_column=Column(Text, nullable=False, server_default="NOT_STARTED"),
    )
    execution_error: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    executed_at: datetime | None = _ts(nullable=True)
    request_id: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    created_at: datetime | None = _now()
    updated_at: datetime | None = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=False, server_default=func.now()),
    )


class AuditLog(SQLModel, table=True):
    """Nhật ký kiểm toán chỉ ghi thêm (append-only, lưu tối thiểu 24 tháng)."""

    __tablename__ = "audit_log"

    id: uuid.UUID = _uuid()
    staff_id: uuid.UUID | None = Field(default=None, nullable=True)
    actor_ref: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    approval_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(Uuid, ForeignKey("approval_request.id", ondelete="RESTRICT"), nullable=True),
    )
    action: str = Field(sa_column=Column(Text, nullable=False))
    target_ref: str = Field(sa_column=Column(Text, nullable=False))
    target_type: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    target_id: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    before_data: dict[str, Any] | None = Field(default=None, sa_column=Column(JSONB, nullable=True))
    after_data: dict[str, Any] | None = Field(default=None, sa_column=Column(JSONB, nullable=True))
    ip_address: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    request_id: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    idempotency_key: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    source_service: str = Field(default="BE2", sa_column=Column(Text, nullable=False, server_default="BE2"))
    created_at: datetime | None = _now()


class SiteAgent(SQLModel, table=True):
    __tablename__ = "site_agent"

    id: uuid.UUID = _uuid()
    campus_id: uuid.UUID = Field(nullable=False)
    version: str = Field(sa_column=Column(Text, nullable=False))
    last_seen: datetime | None = _ts(nullable=True)
    online: bool = Field(
        default=False,
        sa_column=Column(Boolean, nullable=False, server_default="false"),
    )


class Printer(SQLModel, table=True):
    __tablename__ = "printer"

    id: uuid.UUID = _uuid()
    agent_id: uuid.UUID = Field(
        sa_column=Column(Uuid, ForeignKey("site_agent.id", ondelete="RESTRICT"), nullable=False)
    )
    qr_code: str = Field(sa_column=Column(Text, nullable=False, unique=True))
    name: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    status: str = Field(sa_column=Column(Text, nullable=False))
    supports_color: bool = Field(
        default=False,
        sa_column=Column(Boolean, nullable=False, server_default="false"),
    )
    supports_a3: bool = Field(
        default=False,
        sa_column=Column(Boolean, nullable=False, server_default="false"),
    )


class SupportTicket(SQLModel, table=True):
    __tablename__ = "support_ticket"

    id: uuid.UUID = _uuid()
    user_id: uuid.UUID = Field(nullable=False)
    job_id: uuid.UUID | None = Field(default=None, nullable=True)
    payment_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(Uuid, ForeignKey("payment.id", ondelete="SET NULL"), nullable=True),
    )
    assignee_id: uuid.UUID | None = Field(default=None, nullable=True)
    level: int = Field(default=1, sa_column=Column(Integer, nullable=False, server_default="1"))
    status: str = Field(default="OPEN", sa_column=Column(Text, nullable=False, server_default="OPEN"))
    created_at: datetime | None = _now()


class IdempotencyRecord(SQLModel, table=True):
    __tablename__ = "idempotency_record"

    scope: str = Field(sa_column=Column(Text, primary_key=True, nullable=False))
    idem_key: str = Field(sa_column=Column(Text, primary_key=True, nullable=False))
    request_hash: str = Field(sa_column=Column(Text, nullable=False))
    status_code: int = Field(sa_column=Column(Integer, nullable=False))
    response_body: dict[str, Any] = Field(sa_column=Column(JSONB, nullable=False))
    created_at: datetime | None = _now()
