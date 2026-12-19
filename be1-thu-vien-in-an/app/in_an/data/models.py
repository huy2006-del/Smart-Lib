"""Bảng phần 03 In ấn (ERD 3.3). Máy in thuộc BE 2, BE 1 chỉ lưu printer_id (không khóa ngoại)."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import CHAR, BigInteger, Column, Text
from sqlmodel import Field, SQLModel

from app.core.mau_bang import cot_tao_luc, cot_thoi_diem, cot_tien, cot_uuid


class PrintFile(SQLModel, table=True):
    __tablename__ = "print_file"
    id: uuid.UUID = cot_uuid()
    owner_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    storage_key: str = Field(max_length=300)
    pdf_storage_key: str | None = Field(default=None, max_length=300)
    original_name: str = Field(max_length=300)
    content_type: str = Field(max_length=100)
    size_bytes: int = Field(sa_column=Column(BigInteger, nullable=False))
    source: str = Field(default="UPLOAD", max_length=20)  # UPLOAD, CAMERA, GOOGLE_DRIVE
    status: str = Field(default="UPLOADING", max_length=20)  # UPLOADING, PROCESSING, READY, REJECTED, DELETED
    page_count: int | None = None
    scan_status: str = Field(default="PENDING", max_length=20)  # PENDING, CLEAN, INFECTED, SKIPPED
    reject_reason: str | None = Field(default=None, max_length=200)
    delete_after: datetime = cot_thoi_diem(nullable=False)
    deleted_at: datetime | None = cot_thoi_diem()
    created_at: datetime | None = cot_tao_luc()


class PrintQuote(SQLModel, table=True):
    """Báo giá đã chốt (giá chốt tại thời điểm gửi lệnh, BRD 5.2)."""

    __tablename__ = "print_quote"
    id: uuid.UUID = cot_uuid()
    user_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    file_id: uuid.UUID = Field(foreign_key="print_file.id")
    campus_id: uuid.UUID = Field(foreign_key="campus.id")
    copies: int
    paper_size: str = Field(max_length=5)
    color: str = Field(max_length=10)
    duplex: bool
    page_range: str | None = Field(default=None, max_length=100)
    pages_selected: int
    sheets_planned: int
    free_sheets: int
    paid_sheets: int
    unit_price: Decimal = cot_tien(default=None)
    total: Decimal = cot_tien(default=None)
    price_snapshot_id: str | None = Field(default=None, max_length=100)
    incident_id: uuid.UUID | None = None
    original_value: Decimal | None = cot_tien(default=None, nullable=True)
    expires_at: datetime = cot_thoi_diem(nullable=False)
    used_at: datetime | None = cot_thoi_diem()
    created_at: datetime | None = cot_tao_luc()


class PrintJob(SQLModel, table=True):
    """Lệnh in.

    Thu theo lệnh (PER_JOB, mặc định): AWAITING_PAYMENT → HELD → RELEASED → PRINTING → COMPLETED/PARTIAL,
    hoặc EXPIRED / CANCELLED. Ví (WALLET): PENDING_HOLD → HELD → ... (HOLD_FAILED khi không giữ được tiền).
    """

    __tablename__ = "print_job"
    id: uuid.UUID = cot_uuid()
    code: str = Field(max_length=12, unique=True)
    user_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    file_id: uuid.UUID = Field(foreign_key="print_file.id")
    quote_id: uuid.UUID = Field(foreign_key="print_quote.id", unique=True)
    campus_id: uuid.UUID = Field(foreign_key="campus.id")
    printer_id: str | None = Field(default=None, max_length=64)
    printer_name: str | None = Field(default=None, max_length=100)
    copies: int
    paper_size: str = Field(max_length=5)
    color: str = Field(max_length=10)
    duplex: bool
    page_range: str | None = Field(default=None, max_length=100)
    sheets_planned: int
    sheets_printed: int = 0
    free_sheets_held: int = 0
    free_sheets_used: int = 0
    unit_price: Decimal = cot_tien(default=None)
    amount_held: Decimal = cot_tien()
    amount_captured: Decimal = cot_tien()
    price_snapshot_id: str | None = Field(default=None, max_length=100)
    payment_mode: str = Field(default="PER_JOB", max_length=10)
    hold_ref: str | None = Field(default=None, max_length=100)
    payment_ref: str | None = Field(default=None, max_length=100)
    amount_paid: Decimal = cot_tien()
    amount_refunded: Decimal = cot_tien()
    quota_month: str | None = Field(default=None, sa_type=CHAR(7))
    status: str = Field(max_length=20)
    status_reason: str | None = Field(default=None, max_length=200)
    incident_mode: bool = False
    incident_id: uuid.UUID | None = None
    expires_at: datetime | None = cot_thoi_diem()
    released_at: datetime | None = cot_thoi_diem()
    finished_at: datetime | None = cot_thoi_diem()
    created_at: datetime | None = cot_tao_luc()
    # Gọi tiền sang BE 2 tách khỏi transaction: lỗi thì job thử lại đến khi DONE
    settlement: str = Field(default="NONE", max_length=10)  # NONE, PENDING, DONE
    settlement_attempts: int = 0
    free_refunded: bool = False


class PrintEvent(SQLModel, table=True):
    __tablename__ = "print_event"
    event_id: str = Field(primary_key=True, max_length=100)  # agent (BE 2) sinh, chống trùng
    job_id: uuid.UUID = Field(foreign_key="print_job.id")
    printer_id: str | None = Field(default=None, max_length=64)
    event_type: str = Field(max_length=20)  # RELEASED, PROGRESS, JAM, OUT_OF_TONER, ERROR, DONE
    sheets: int = 0
    detail: str | None = Field(default=None, sa_type=Text)
    occurred_at: datetime = cot_thoi_diem(nullable=False)
    received_at: datetime | None = cot_tao_luc()


class FreeQuota(SQLModel, table=True):
    __tablename__ = "free_quota"
    user_id: uuid.UUID = Field(primary_key=True, foreign_key="app_user.id")
    year_month: str = Field(primary_key=True, sa_type=CHAR(7))
    granted: int
    used: int = 0
    held: int = 0


class PrintRefund(SQLModel, table=True):
    """Hoàn tiền in lỗi (SQ-07). Mỗi lệnh một lần, tối đa bằng số tiền của lệnh."""

    __tablename__ = "print_refund"
    id: uuid.UUID = cot_uuid()
    job_id: uuid.UUID = Field(foreign_key="print_job.id", unique=True)
    user_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    amount: Decimal = cot_tien(default=None)
    free_sheets: int = 0
    reason: str = Field(sa_type=Text)
    has_error_log: bool
    requested_by: uuid.UUID = Field(foreign_key="app_user.id")
    approved_by: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    # BY_BE2 | PENDING | DONE | NONE (migration 0002): ai chuyển tiền và đã chuyển chưa
    transfer_status: str = Field(default="BY_BE2", max_length=10, sa_column_kwargs={"server_default": "BY_BE2"})
    transfer_attempts: int = Field(default=0, sa_column_kwargs={"server_default": "0"})
    created_at: datetime | None = cot_tao_luc()
