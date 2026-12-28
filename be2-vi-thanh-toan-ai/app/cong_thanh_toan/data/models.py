"""Bảng phần 02 Cổng thanh toán, Hoàn tiền & Đối soát (6 bảng pilot)."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Numeric, Text, Uuid, func
from sqlmodel import Field, SQLModel

from app.core.mau_bang import cot_tao_luc as _now
from app.core.mau_bang import cot_thoi_diem as _ts
from app.core.mau_bang import cot_uuid as _uuid


class Payment(SQLModel, table=True):
    __tablename__ = "payment"

    id: uuid.UUID = _uuid()
    job_id: uuid.UUID | None = Field(default=None, nullable=True)
    fine_id: uuid.UUID | None = Field(default=None, nullable=True)
    user_id: uuid.UUID | None = Field(default=None, nullable=True)
    provider: str = Field(sa_column=Column(Text, nullable=False))
    amount: int = Field(sa_column=Column(Numeric(12, 0), nullable=False))
    status: str = Field(sa_column=Column(Text, nullable=False))
    idempotency_key: str = Field(sa_column=Column(Text, nullable=False, unique=True))
    provider_ref: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    created_at: datetime | None = _now()


class PaymentNotification(SQLModel, table=True):
    __tablename__ = "payment_notification"

    id: uuid.UUID = _uuid()
    payment_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("payment.id", ondelete="RESTRICT"), nullable=False))
    event_key: str = Field(sa_column=Column(Text, nullable=False, unique=True))
    received_at: datetime | None = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=False, server_default=func.now()),
    )
    verified: bool = Field(
        default=False,
        sa_column=Column(Boolean, nullable=False, server_default="false"),
    )


class RefundLimit(SQLModel, table=True):
    __tablename__ = "refund_limit"

    id: uuid.UUID = _uuid()
    staff_id: uuid.UUID = Field(nullable=False)
    per_action: int = Field(sa_column=Column(Numeric(12, 0), nullable=False))
    per_day: int = Field(sa_column=Column(Numeric(12, 0), nullable=False))
    valid_from: datetime = _ts(nullable=False)


class Refund(SQLModel, table=True):
    __tablename__ = "refund"

    id: uuid.UUID = _uuid()
    approval_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(Uuid, ForeignKey("approval_request.id", ondelete="RESTRICT"), nullable=True, unique=True),
    )
    payment_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("payment.id", ondelete="RESTRICT"), nullable=False))
    amount: int = Field(sa_column=Column(Numeric(12, 0), nullable=False))
    status: str = Field(sa_column=Column(Text, nullable=False))
    reason: str = Field(sa_column=Column(Text, nullable=False))
    created_at: datetime | None = _now()


class ReconciliationRun(SQLModel, table=True):
    __tablename__ = "reconciliation_run"

    id: uuid.UUID = _uuid()
    business_date: date = Field(sa_column=Column(Date, nullable=False))
    provider: str = Field(sa_column=Column(Text, nullable=False))
    started_at: datetime | None = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=False, server_default=func.now()),
    )
    status: str = Field(sa_column=Column(Text, nullable=False))


class ReconciliationItem(SQLModel, table=True):
    __tablename__ = "reconciliation_item"

    id: uuid.UUID = _uuid()
    payment_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(Uuid, ForeignKey("payment.id", ondelete="RESTRICT"), nullable=True),
    )
    ledger_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(Uuid, ForeignKey("ledger_entry.id", ondelete="RESTRICT"), nullable=True),
    )
    run_id: uuid.UUID = Field(
        sa_column=Column(Uuid, ForeignKey("reconciliation_run.id", ondelete="RESTRICT"), nullable=False)
    )
    provider_ref: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    mismatch_type: str = Field(sa_column=Column(Text, nullable=False))
    amount: int = Field(sa_column=Column(Numeric(12, 0), nullable=False))
    status: str = Field(sa_column=Column(Text, nullable=False))
