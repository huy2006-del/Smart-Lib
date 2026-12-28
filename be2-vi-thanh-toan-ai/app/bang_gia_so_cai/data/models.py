"""Bảng phần 01 Bảng giá, Ví và Sổ cái (4 bảng pilot: price_table, price_rule, price_snapshot, ledger_entry)."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, Numeric, Text, UniqueConstraint, Uuid, func
from sqlmodel import Field, SQLModel

from app.core.mau_bang import cot_thoi_diem as _ts
from app.core.mau_bang import cot_uuid as _uuid


class PriceTable(SQLModel, table=True):
    __tablename__ = "price_table"

    id: uuid.UUID = _uuid()
    version: str = Field(sa_column=Column(Text, nullable=False, unique=True))
    valid_from: datetime = _ts(nullable=False)
    valid_to: datetime | None = _ts(nullable=True)


class PriceRule(SQLModel, table=True):
    __tablename__ = "price_rule"
    __table_args__ = (
        UniqueConstraint(
            "table_id",
            "reader_group",
            "paper_size",
            "color",
            "sides",
            name="uq_price_rule_combo",
        ),
    )

    id: uuid.UUID = _uuid()
    table_id: uuid.UUID = Field(
        sa_column=Column(Uuid, ForeignKey("price_table.id", ondelete="RESTRICT"), nullable=False)
    )
    reader_group: str = Field(sa_column=Column(Text, nullable=False))
    paper_size: str = Field(sa_column=Column(Text, nullable=False))
    color: bool = Field(nullable=False)
    sides: int = Field(sa_column=Column(Integer, nullable=False))
    unit_price: int = Field(sa_column=Column(Numeric(12, 0), nullable=False))


class PriceSnapshot(SQLModel, table=True):
    __tablename__ = "price_snapshot"

    id: uuid.UUID = _uuid()
    rule_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("price_rule.id", ondelete="RESTRICT"), nullable=False))
    user_id: uuid.UUID = Field(nullable=False)
    amount: int = Field(sa_column=Column(Numeric(12, 0), nullable=False))
    billable_sheets: int = Field(sa_column=Column(Integer, nullable=False))
    expires_at: datetime = _ts(nullable=False)
    used_at: datetime | None = _ts(nullable=True)


class LedgerEntry(SQLModel, table=True):
    """Sổ cái kế toán chỉ ghi thêm (append-only 10 năm theo Luật Kế toán)."""

    __tablename__ = "ledger_entry"

    id: uuid.UUID = _uuid()
    refund_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(Uuid, ForeignKey("refund.id", ondelete="RESTRICT"), nullable=True),
    )
    payment_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(Uuid, ForeignKey("payment.id", ondelete="RESTRICT"), nullable=True),
    )
    idempotency_key: str = Field(sa_column=Column(Text, nullable=False, unique=True))
    amount: int = Field(sa_column=Column(Numeric(12, 0), nullable=False))
    entry_type: str = Field(sa_column=Column(Text, nullable=False))
    posted_at: datetime | None = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=False, server_default=func.now()),
    )
