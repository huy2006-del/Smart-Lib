"""Tiện ích khai báo cột dùng chung cho SQLModel (đồng bộ 100% với BE 1)."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import Column, DateTime, Numeric, func
from sqlmodel import Field


def cot_uuid() -> Any:
    return Field(default_factory=uuid.uuid4, primary_key=True)


def cot_tao_luc() -> Any:
    return Field(default=None, sa_column=Column(DateTime(timezone=True), nullable=False, server_default=func.now()))


def cot_thoi_diem(nullable: bool = True, index: bool = False) -> Any:
    return Field(default=None, sa_column=Column(DateTime(timezone=True), nullable=nullable, index=index))


def cot_tien(default: int | None = 0, nullable: bool = False) -> Any:
    """Tiền VND, numeric(12,0)."""
    sd = None if default is None else str(default)
    return Field(default=default, sa_column=Column(Numeric(12, 0), nullable=nullable, server_default=sd))
