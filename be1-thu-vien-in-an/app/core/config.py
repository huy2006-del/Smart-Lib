"""Cấu hình đọc từ biến môi trường (.env). Xem .env.example ở gốc repo để biết ý nghĩa từng biến."""

import logging
import secrets
import warnings
from functools import lru_cache
from typing import Annotated, Literal, Self

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


def _ds(v: object) -> list[str]:
    if isinstance(v, str):
        return [s.strip() for s in v.split(",") if s.strip()]
    if isinstance(v, (list, tuple, set)):
        return list(v)
    if v is None:
        return []
    raise ValueError("Cần danh sách hoặc chuỗi phân cách bằng dấu phẩy")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), extra="ignore", env_ignore_empty=True, hide_input_in_errors=True
    )

    ENVIRONMENT: Literal["local", "dev", "test", "staging", "production", "prod"] = "local"
    DATABASE_URL: str = "postgresql+psycopg://smartlib:smartlib@localhost:5432/smartlib_be1"
    # Đường gốc khi chạy sau Traefik (ví dụ /api). Chỉ ảnh hưởng tài liệu /docs.
    ROOT_PATH: str = ""
    TRUSTED_PROXIES: Annotated[list[str], NoDecode] = Field(default_factory=list)
    ALLOW_ANY_NETWORK_IN_DEV: bool = False
    CORS_ORIGINS: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost", "http://localhost:5173"]
    )

    # ===== Xác thực =====
    JWT_SECRET: str = "dev-secret-chi-dung-khi-dev-doi-khi-chay-that"
    ACCESS_TOKEN_TTL_MINUTES: int = 15
    REFRESH_TOKEN_TTL_DAYS: int = 30
    # Đơn vị giờ, giữ tên biến cũ cho các bản triển khai đang chuyển đổi.
    STAFF_REFRESH_TOKEN_TTL: int = Field(default=12, ge=1)
    legacy_staff_ttl: int | None = Field(
        default=None, validation_alias="STAFF_REFRESH_TOKEN_TTL_HOURS", ge=1, exclude=True
    )
    GOOGLE_SYNC_INTERVAL_MINUTES: int = Field(default=30, ge=1)
    GOOGLE_SYNC_STALE_HOURS: int = Field(default=24, ge=1)
    GOOGLE_SYNC_BATCH_SIZE: int = Field(default=50, ge=1)
    GOOGLE_CLIENT_IDS: Annotated[list[str], NoDecode] = Field(default_factory=list)
    GOOGLE_ALLOWED_DOMAIN: str = ""
    GOOGLE_DIRECTORY_SA_JSON: str = ""
    GOOGLE_DIRECTORY_ADMIN_EMAIL: str = ""
    AUTH_DEV_LOGIN: bool = False
    QR_TOKEN_TTL_SECONDS: int = 30
    CONSENT_VERSION: str = "2026-09"
    STAFF_MFA_REQUIRED: bool = True
    MFA_ENC_KEY: str = ""
    MFA_LEGACY_KEY_FALLBACK: bool = False
    MFA_MAX_ATTEMPTS: int = Field(default=5, ge=1)
    MFA_LOCK_MINUTES: int = Field(default=15, ge=1)
    MFA_ISSUER: str = "Smart-Lib"

    # ===== BE 2 =====
    AUDIT_BATCH_SIZE: int = Field(default=50, ge=1)
    AUDIT_MAX_ATTEMPTS: int = Field(default=8, ge=1)
    BE2_MODE: Literal["fake", "http"] = "fake"
    BE2_BASE_URL: str = "http://localhost:3002"
    SERVICE_TOKEN: str = "dev-service-token"

    # ===== Thanh toán lệnh in =====
    PAYMENT_MODE: Literal["PER_JOB", "WALLET"] = "PER_JOB"
    PRINT_PAYMENT_TIMEOUT_MINUTES: int = 15

    # ===== Phần mềm thư viện của trường (ILS) =====
    ILS_MODE: Literal["NONE", "SIP2", "REST", "CUSTOM"] = "NONE"
    SIP2_HOST: str = ""
    SIP2_PORT: int = 6001
    SIP2_USER: str = ""
    SIP2_PASSWORD: str = ""
    SIP2_LOCATION: str = ""
    SIP2_INSTITUTION: str = ""
    SIP2_TIMEOUT_MS: int = 5000
    SIP2_PATRON_ID_FIELD: Literal["student_code", "card"] = "student_code"
    SIP2_ENCODING: Literal["utf8", "latin1"] = "utf8"
    ILS_REST_BASE_URL: str = ""
    ILS_REST_TOKEN: str = ""
    ILS_CUSTOM_BASE_URL: str = ""
    ILS_CUSTOM_TOKEN: str = ""

    # ===== Kho file =====
    STORAGE_MODE: Literal["memory", "s3"] = "memory"
    S3_ENDPOINT: str = ""
    S3_PUBLIC_ENDPOINT: str = ""
    S3_REGION: str = "vn-hcm-1"
    S3_BUCKET: str = "smartlib-print"
    S3_ACCESS_KEY: str = ""
    S3_SECRET_KEY: str = ""
    PUBLIC_BASE_URL: str = "http://localhost:8000"
    CLAMAV_HOST: str = ""
    CLAMAV_PORT: int = 3310
    SOFFICE_BIN: str = ""
    MAX_UPLOAD_MB: int = 50

    # ===== Quy tắc nghiệp vụ (chốt 16/12/2026) =====
    PRINT_JOB_HOLD_HOURS: int = 24
    PRINT_QUOTE_TTL_MINUTES: int = 15
    FREE_SHEETS_PER_MONTH: int = 3
    FREE_SHEETS_GROUPS: Annotated[list[str], NoDecode] = Field(default_factory=lambda: ["STUDENT", "LECTURER", "STAFF"])
    FREE_SHEETS_ONLY_A4_BW: bool = False
    INCIDENT_DEFAULT_HOURS: int = 1
    INCIDENT_DEFAULT_SHEET_LIMIT: int = 20
    RESERVATION_HOLD_DAYS: int = 3
    BLOCK_BORROW_ON_UNPAID_FINES: bool = False
    REFUND_MAX_COUNT_PER_READER_30D: int = 3
    REFUND_MAX_AMOUNT_PER_READER_30D: int = 100_000

    # ===== Thời hạn lưu dữ liệu cá nhân =====
    RETENTION_LOAN_HISTORY_MONTHS: int = 24
    RETENTION_PRINT_JOB_MONTHS: int = 12
    RETENTION_INACTIVE_ACCOUNT_MONTHS: int = 12
    RETENTION_NOTIFICATION_DAYS: int = 90

    # ===== Thông báo đẩy (FCM / APNs) =====
    PUSH_MODE: Literal["fake", "real"] = "fake"
    FCM_PROJECT_ID: str = ""
    FCM_SA_JSON: str = ""
    APNS_KEY_ID: str = ""
    APNS_TEAM_ID: str = ""
    APNS_BUNDLE_ID: str = ""
    APNS_PRIVATE_KEY: str = ""
    APNS_USE_SANDBOX: bool = True

    IDEMPOTENCY_STALE_MINUTES: int = Field(default=15, ge=1)
    SCHEDULER_ENABLED: bool = True

    @model_validator(mode="after")
    def _staff_ttl(self) -> Self:
        if self.legacy_staff_ttl is not None:
            warnings.warn(
                "STAFF_REFRESH_TOKEN_TTL_HOURS deprecated, dùng STAFF_REFRESH_TOKEN_TTL (giờ)",
                FutureWarning,
                stacklevel=2,
            )
            if "STAFF_REFRESH_TOKEN_TTL" not in self.model_fields_set:
                self.STAFF_REFRESH_TOKEN_TTL = self.legacy_staff_ttl
        self.STAFF_REFRESH_TOKEN_TTL = min(self.STAFF_REFRESH_TOKEN_TTL, 12)
        return self

    @model_validator(mode="after")
    def _bi_mat(self) -> Self:
        defaults = {
            "doi-chuoi-bi-mat-jwt-dai-it-nhat-32-ky-tu",
            "doi-token-noi-bo-be2-goi-be1",
            "dev-secret-chi-dung-khi-dev-doi-khi-chay-that",
            "dev-service-token",
        }
        weak = [
            name
            for name in ("JWT_SECRET", "SERVICE_TOKEN", "MFA_ENC_KEY")
            if len(getattr(self, name).strip()) < 32 or getattr(self, name).strip() in defaults
        ]
        if self.MFA_ENC_KEY and self.MFA_ENC_KEY in (self.JWT_SECRET, self.SERVICE_TOKEN):
            weak.append("MFA_ENC_KEY")
        if weak:
            msg = "Cần bí mật riêng, khác mặc định, tối thiểu 32 ký tự cho " + ", ".join(weak)
            if self.ENVIRONMENT in {"production", "prod"}:
                raise ValueError(msg)
            logging.getLogger(__name__).warning(msg)
        if not self.MFA_ENC_KEY:
            logging.getLogger(__name__).warning("MFA_ENC_KEY tạm chỉ dùng được trong tiến trình này")
            self.MFA_ENC_KEY = secrets.token_hex(32)
        return self

    @field_validator("TRUSTED_PROXIES", "GOOGLE_CLIENT_IDS", "FREE_SHEETS_GROUPS", "CORS_ORIGINS", mode="before")
    @classmethod
    def _tach_dau_phay(cls, v: object) -> list[str]:
        return _ds(v)

    @field_validator("DATABASE_URL")
    @classmethod
    def _driver_psycopg(cls, v: str) -> str:
        # Chấp nhận cả postgres:// và postgresql:// cho tiện, luôn dùng psycopg 3
        for p in ("postgres://", "postgresql://"):
            if v.startswith(p):
                return "postgresql+psycopg://" + v[len(p) :]
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
