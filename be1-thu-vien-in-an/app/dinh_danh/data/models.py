"""Bảng phần 01 Định danh và tổ chức (ERD 3.1). Ràng buộc CHECK / index đặc biệt nằm ở migration Alembic."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, Column, DateTime, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

from app.core.mau_bang import cot_tao_luc as _now
from app.core.mau_bang import cot_thoi_diem as _ts
from app.core.mau_bang import cot_uuid as _uuid


class Campus(SQLModel, table=True):
    __tablename__ = "campus"
    id: uuid.UUID = _uuid()
    code: str = Field(max_length=20, unique=True)
    name: str = Field(max_length=200)
    is_pilot: bool = False
    # Dải IP (CIDR) Wi-Fi thư viện. Rỗng mặc định từ chối
    self_service_networks: list[str] = Field(
        default_factory=list, sa_column=Column(JSONB, nullable=False, server_default="[]")
    )


class AppUser(SQLModel, table=True):
    __tablename__ = "app_user"
    id: uuid.UUID = _uuid()
    # Lưu trên app_user để phiên cũ vẫn bị thu hồi khi gán lại quyền sau khi xóa.
    manually_locked: bool = Field(default=False, exclude=True, sa_column_kwargs={"server_default": "false"})
    token_version: int = Field(default=0, exclude=True, sa_column_kwargs={"server_default": "0"})
    student_code: str | None = Field(default=None, max_length=30, unique=True)
    google_subject: str | None = Field(default=None, max_length=64, unique=True)
    email: str = Field(max_length=254, unique=True)
    full_name: str = Field(max_length=200)
    user_group: str = Field(default="STUDENT", max_length=20)
    status: str = Field(default="ACTIVE", max_length=20)
    home_campus_id: uuid.UUID | None = Field(default=None, foreign_key="campus.id")
    sync_attempted_at: datetime | None = Field(default=None, exclude=True, sa_column=Column(DateTime(timezone=True)))
    last_synced_at: datetime | None = _ts()
    inactive_since: datetime | None = _ts()
    anonymized_at: datetime | None = _ts()
    created_at: datetime | None = _now()


class StaffAccount(SQLModel, table=True):
    __tablename__ = "staff_account"
    user_id: uuid.UUID = Field(primary_key=True, foreign_key="app_user.id")
    # LIBRARIAN, ADMIN, SUPPORT_L2, ACCOUNTANT (kế toán)
    role: str = Field(max_length=20)
    mfa_required: bool = True
    allowed_networks: list[str] = Field(
        default_factory=list, sa_column=Column(JSONB, nullable=False, server_default="[]")
    )


class StaffMfa(SQLModel, table=True):
    __tablename__ = "staff_mfa"
    user_id: uuid.UUID = Field(primary_key=True, foreign_key="app_user.id", ondelete="CASCADE")
    failed_attempts: int = Field(default=0, sa_column_kwargs={"server_default": "0"})
    locked_until: datetime | None = _ts()
    secret_enc: str = Field(sa_type=Text)
    enabled_at: datetime | None = _ts()
    last_step: int = Field(default=0, sa_column=Column(BigInteger, nullable=False, server_default="0"))
    created_at: datetime | None = _now()


class StaffCampusScope(SQLModel, table=True):
    __tablename__ = "staff_campus_scope"
    user_id: uuid.UUID = Field(primary_key=True, foreign_key="staff_account.user_id", ondelete="CASCADE")
    campus_id: uuid.UUID = Field(primary_key=True, foreign_key="campus.id")


class CardMapping(SQLModel, table=True):
    __tablename__ = "card_mapping"
    id: uuid.UUID = _uuid()
    user_id: uuid.UUID = Field(foreign_key="app_user.id")
    card_type: str = Field(max_length=20)
    card_value: str = Field(max_length=100, unique=True)
    active: bool = True
    created_at: datetime | None = _now()


class QrToken(SQLModel, table=True):
    __tablename__ = "qr_token"
    nonce: str = Field(primary_key=True, max_length=64)
    user_id: uuid.UUID = Field(foreign_key="app_user.id")
    expires_at: datetime = Field(sa_column=Column(DateTime(timezone=True), nullable=False))
    used_at: datetime | None = _ts()


class ConsentRecord(SQLModel, table=True):
    __tablename__ = "consent_record"
    __table_args__ = (
        UniqueConstraint("user_id", "consent_version", name="consent_record_user_id_consent_version_key"),
    )
    id: uuid.UUID = _uuid()
    user_id: uuid.UUID = Field(foreign_key="app_user.id")
    consent_version: str = Field(max_length=20)
    accepted_at: datetime | None = _now()
    withdrawn_at: datetime | None = _ts()


class DataRequest(SQLModel, table=True):
    """Yêu cầu của chủ thể dữ liệu (Luật BVDLCN 91/2025): xuất, xóa, rút đồng ý."""

    __tablename__ = "data_request"
    id: uuid.UUID = _uuid()
    user_id: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    kind: str = Field(max_length=20)
    status: str = Field(default="PENDING", max_length=20)
    reason: str | None = Field(default=None, sa_type=Text)
    note: str | None = Field(default=None, sa_type=Text)
    processed_by: uuid.UUID | None = Field(default=None, foreign_key="app_user.id")
    processed_at: datetime | None = _ts()
    created_at: datetime | None = _now()


class DeviceToken(SQLModel, table=True):
    """Token thiết bị nhận thông báo đẩy (FCM / APNs)."""

    __tablename__ = "device_token"
    id: uuid.UUID = _uuid()
    user_id: uuid.UUID = Field(foreign_key="app_user.id", index=True)
    platform: str = Field(max_length=10)  # FCM, APNS
    token: str = Field(max_length=512, unique=True)
    active: bool = Field(default=True, sa_column_kwargs={"server_default": "true"})
    created_at: datetime | None = _now()
    updated_at: datetime | None = _now()


class IdempotencyRecord(SQLModel, table=True):
    __tablename__ = "idempotency_record"
    user_id: str = Field(primary_key=True, max_length=64)
    request_hash: str | None = Field(default=None, max_length=64)
    idem_key: str = Field(primary_key=True, max_length=100)
    route: str = Field(max_length=200)
    status: str = Field(default="IN_PROGRESS", max_length=20)
    response_status: int | None = None
    response_body: Any | None = Field(default=None, sa_column=Column(JSONB))
    created_at: datetime | None = _now()


class AnonymizeOutbox(SQLModel, table=True):
    __tablename__ = "anonymize_outbox"
    user_id: uuid.UUID = Field(primary_key=True)
    actor_id: uuid.UUID | None = None
    reason: str = Field(sa_type=Text)
    attempts: int = Field(default=0, sa_column_kwargs={"server_default": "0"})
    next_attempt_at: datetime | None = _now()


class AuditOutbox(SQLModel, table=True):
    __tablename__ = "audit_outbox"
    id: uuid.UUID = _uuid()
    payload: dict[str, Any] = Field(sa_column=Column(JSONB, nullable=False))
    attempts: int = Field(default=0, sa_column_kwargs={"server_default": "0"})
    status: str = Field(default="PENDING", max_length=10, sa_column_kwargs={"server_default": "PENDING"})
    next_attempt_at: datetime | None = _now()
    created_at: datetime | None = _now()
