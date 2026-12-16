"""Dữ liệu vào của phần 04 Máy in, sự cố."""

import datetime as dt
import uuid
from typing import Literal

from pydantic import BaseModel, Field


class BatSuCo(BaseModel):
    scope: Literal["ALL", "CAMPUS"]
    campus_id: uuid.UUID | None = None
    reason: str = Field(min_length=3, max_length=500)
    per_user_sheet_limit: int | None = Field(default=None, ge=1, le=500, examples=[20])
    duration_hours: int | None = Field(default=None, ge=1, le=24, examples=[1])


class NhaTaiMay(BaseModel):
    printer_qr: str = Field(
        min_length=3, max_length=100, examples=["SLP1.CS1-T1-01"], description="Nội dung mã QR cố định dán trên máy in"
    )
    job_ids: list[uuid.UUID] | None = Field(
        default=None, max_length=20, description="Chỉ nhả các lệnh này. Bỏ trống: nhả mọi lệnh đã trả tiền tại cơ sở"
    )


class SuKien(BaseModel):
    event_id: str = Field(min_length=1, max_length=100, description="Agent sinh, duy nhất")
    job_id: uuid.UUID
    printer_id: str | None = Field(default=None, max_length=64)
    event_type: Literal["RELEASED", "PROGRESS", "JAM", "OUT_OF_TONER", "ERROR", "DONE"]
    sheets: int = Field(ge=0, description="Số tờ đã in tính đến sự kiện này (bộ đếm máy)")
    detail: str | None = Field(default=None, max_length=1000)
    occurred_at: dt.datetime


class GuiSuKien(BaseModel):
    events: list[SuKien] = Field(max_length=500)
