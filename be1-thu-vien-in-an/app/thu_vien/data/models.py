"""Bảng phần 02 Thư viện (ERD 3.2). tsvector, index một phần, ràng buộc loại trừ nằm ở migration Alembic."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Column, Date, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

from app.core.mau_bang import cot_tao_luc, cot_thoi_diem, cot_tien, cot_uuid


class Title(SQLModel, table=True):
    """Đầu sách. Cột search_vector (tìm kiếm toàn văn) do PostgreSQL tự sinh."""

    __tablename__ = "title"
    id: uuid.UUID = cot_uuid()
    isbn: str | None = Field(default=None, max_length=20)
    name: str = Field(max_length=500)
    authors: str | None = Field(default=None, sa_type=Text)
    publisher: str | None = Field(default=None, max_length=300)
    pub_year: int | None = None
    subject: str | None = Field(default=None, max_length=200)
    material_type: str = Field(default="BOOK", max_length=20)  # BOOK, THESIS, RARE
    created_at: datetime | None = cot_tao_luc()


class Copy(SQLModel, table=True):
    """Bản sách, khớp 1-1 với mã vạch."""

    __tablename__ = "copy"
    id: uuid.UUID = cot_uuid()
    title_id: uuid.UUID = Field(foreign_key="title.id")
    barcode: str = Field(max_length=50, unique=True)
    campus_id: uuid.UUID = Field(foreign_key="campus.id")
    shelf_code: str | None = Field(default=None, max_length=30)
    # AVAILABLE, ON_LOAN, ON_HOLD (giữ cho đặt trước), LOST
    status: str = Field(default="AVAILABLE", max_length=20)
    created_at: datetime | None = cot_tao_luc()


class LoanPolicy(SQLModel, table=True):
    __tablename__ = "loan_policy"
    id: uuid.UUID = cot_uuid()
    user_group: str = Field(max_length=20)
    material_type: str = Field(max_length=20)
    max_items: int  # 0 = chỉ đọc tại chỗ
    loan_days: int
    max_renewals: int
    renew_days: int
    fine_per_day: Decimal = cot_tien(default=None)
    effective_from: date = Field(sa_column=Column(Date, nullable=False))
    effective_to: date | None = Field(default=None, sa_column=Column(Date))


class Loan(SQLModel, table=True):
    __tablename__ = "loan"
    id: uuid.UUID = cot_uuid()
    copy_id: uuid.UUID = Field(foreign_key="copy.id")
    user_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")  # NULL sau thời hạn lưu
    user_group: str | None = Field(default=None, max_length=20)
    external_ref: str | None = Field(default=None, max_length=100)  # mã giao dịch bên phần mềm thư viện
    policy_id: uuid.UUID = Field(foreign_key="loan_policy.id")
    borrow_campus_id: uuid.UUID = Field(foreign_key="campus.id")
    return_campus_id: uuid.UUID | None = Field(default=None, foreign_key="campus.id")
    borrowed_at: datetime | None = cot_tao_luc()
    due_date: date = Field(sa_column=Column(Date, nullable=False))
    returned_at: datetime | None = cot_thoi_diem()
    renew_count: int = 0
    channel: str = Field(max_length=20)  # APP_SELF, COUNTER, COUNTER_OFFLINE
    client_txn_id: str | None = Field(default=None, max_length=64, unique=True)
    handled_by: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")


class Reservation(SQLModel, table=True):
    __tablename__ = "reservation"
    id: uuid.UUID = cot_uuid()
    title_id: uuid.UUID = Field(foreign_key="title.id")
    user_id: uuid.UUID = Field(foreign_key="app_user.id")
    pickup_campus_id: uuid.UUID = Field(foreign_key="campus.id")
    status: str = Field(default="WAITING", max_length=20)  # WAITING, READY, FULFILLED, EXPIRED, CANCELLED
    copy_id: uuid.UUID | None = Field(default=None, foreign_key="copy.id")
    hold_until: datetime | None = cot_thoi_diem()
    created_at: datetime | None = cot_tao_luc()


class Fine(SQLModel, table=True):
    __tablename__ = "fine"
    id: uuid.UUID = cot_uuid()
    loan_id: uuid.UUID | None = Field(default=None, foreign_key="loan.id")
    user_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    # OVERDUE, LOST, DAMAGED, ILS_BALANCE (số dư phí từ phần mềm thư viện)
    fine_type: str = Field(max_length=20)
    amount: Decimal = cot_tien(default=None)
    status: str = Field(default="UNPAID", max_length=20)  # UNPAID, PAID, WAIVED
    payment_ref: str | None = Field(default=None, max_length=100)
    ils_sync: str = Field(default="NONE", max_length=10)  # NONE, PENDING, DONE
    note: str | None = Field(default=None, sa_type=Text)
    created_at: datetime | None = cot_tao_luc()
    updated_at: datetime | None = cot_tao_luc()


class NotificationLog(SQLModel, table=True):
    __tablename__ = "notification_log"
    __table_args__ = (UniqueConstraint("user_id", "kind", "ref_id", name="notification_log_user_id_kind_ref_id_key"),)
    id: uuid.UUID = cot_uuid()
    user_id: uuid.UUID = Field(foreign_key="app_user.id")
    kind: str = Field(max_length=30)  # DUE_3D, DUE_1D, OVERDUE, RESERVED_READY, PRINT_EXPIRED...
    ref_id: str = Field(max_length=100)
    sent_at: datetime | None = cot_tao_luc()


class OfflineConflict(SQLModel, table=True):
    """Giao dịch quầy offline bị xung đột, chờ thủ thư xử lý tay (SQ-09)."""

    __tablename__ = "offline_conflict"
    id: uuid.UUID = cot_uuid()
    client_txn_id: str = Field(max_length=64, unique=True)
    campus_id: uuid.UUID = Field(foreign_key="campus.id")
    payload: Any = Field(sa_column=Column(JSONB, nullable=False))
    reason: str = Field(max_length=100)
    submitted_by: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    resolved_at: datetime | None = cot_thoi_diem()
    resolved_by: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    resolution: str | None = Field(default=None, sa_type=Text)
    created_at: datetime | None = cot_tao_luc()


class OfflineTxn(SQLModel, table=True):
    """Giao dịch quầy offline đã xử lý (chống trùng theo client_txn_id)."""

    __tablename__ = "offline_txn"
    client_txn_id: str = Field(primary_key=True, max_length=64)
    campus_id: uuid.UUID = Field(foreign_key="campus.id")
    txn_type: str = Field(max_length=10)  # BORROW, RETURN
    result: str = Field(max_length=20)  # APPLIED, CONFLICT
    detail: Any | None = Field(default=None, sa_column=Column(JSONB))
    processed_at: datetime | None = cot_tao_luc()
