"""Bảng chế độ sự cố rút gọn cho pilot (ERD 3.3, phần incident).

Pilot: quản trị bật/tắt từ web khi cổng thanh toán hoặc BE 2 lỗi. Bản 1.5: công tắc cục bộ tại agent
(source = LOCAL_CODE), do BE 2 làm phía agent.
"""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import Text
from sqlmodel import Field, SQLModel

from app.core.mau_bang import cot_thoi_diem, cot_tien, cot_uuid


class IncidentMode(SQLModel, table=True):
    __tablename__ = "incident_mode"
    id: uuid.UUID = cot_uuid()
    scope: str = Field(max_length=10)  # ALL, CAMPUS
    campus_id: uuid.UUID | None = Field(default=None, foreign_key="campus.id")
    source: str = Field(max_length=20)  # WEB, LOCAL_CODE
    external_ref: str | None = Field(default=None, max_length=100, unique=True)
    activated_by: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    reason: str = Field(sa_type=Text)
    per_user_sheet_limit: int
    started_at: datetime = cot_thoi_diem(nullable=False)
    auto_end_at: datetime = cot_thoi_diem(nullable=False)
    ended_at: datetime | None = cot_thoi_diem()
    ended_by: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")


class IncidentUsage(SQLModel, table=True):
    __tablename__ = "incident_usage"
    id: uuid.UUID = cot_uuid()
    incident_id: uuid.UUID = Field(foreign_key="incident_mode.id")
    user_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    sheets_used: int = 0
    original_value: Decimal = cot_tien()  # giá gốc để báo cáo thất thu


class IncidentPrint(SQLModel, table=True):
    """Từng lần in miễn phí do sự cố, chống trùng theo event_id khi agent đồng bộ."""

    __tablename__ = "incident_print"
    event_id: str = Field(primary_key=True, max_length=100)
    incident_id: uuid.UUID = Field(foreign_key="incident_mode.id")
    user_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    print_job_id: uuid.UUID | None = Field(default=None, foreign_key="print_job.id")
    sheets: int
    original_value: Decimal = cot_tien()
    occurred_at: datetime = cot_thoi_diem(nullable=False)
