"""Cấu hình BE 2 đọc từ biến môi trường (.env). Khớp quy ước biến môi trường với BE 1."""

from __future__ import annotations

import logging
import warnings
from functools import lru_cache
from typing import Annotated, Literal, Self

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


def _tach_danh_sach(v: object) -> list[str]:
    if isinstance(v, str):
        return [s.strip() for s in v.split(",") if s.strip()]
    if isinstance(v, (list, tuple, set)):
        return [str(s).strip() for s in v if str(s).strip()]
    if v is None:
        return []
    raise ValueError("Cần danh sách hoặc chuỗi phân cách bằng dấu phẩy")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        extra="ignore",
        env_ignore_empty=True,
        hide_input_in_errors=True,
    )

    ENVIRONMENT: Literal["local", "dev", "test", "staging", "production", "prod"] = "local"
    DATABASE_URL: str = "postgresql+psycopg://smartlib_be2:doi-mat-khau-postgres-be2@localhost:5433/smartlib_be2"
    ROOT_PATH: str = ""
    PORT: int = 8000
    TRUSTED_PROXIES: Annotated[list[str], NoDecode] = Field(default_factory=list)
    CORS_ORIGINS: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost", "http://localhost:5173", "http://localhost:3002"]
    )

    # ===== Xác thực (khớp 100% BE 1) =====
    JWT_SECRET: str = "doi-chuoi-bi-mat-jwt-dai-it-nhat-32-ky-tu"
    SERVICE_TOKEN: str = "doi-token-noi-bo-be2-goi-be1"
    STAFF_MFA_REQUIRED: bool = True
    STAFF_REFRESH_TOKEN_TTL: int = Field(default=12, ge=1)
    legacy_staff_ttl: int | None = Field(
        default=None, validation_alias="STAFF_REFRESH_TOKEN_TTL_HOURS", ge=1, exclude=True
    )

    # ===== Tích hợp BE 1 =====
    BE1_BASE_URL: str = "http://localhost:8000"
    BE1_TIMEOUT_SECONDS: float = Field(default=10.0, gt=0)

    # ===== Thanh toán & Báo giá =====
    PAYMENT_MODE: Literal["PER_JOB", "WALLET"] = "PER_JOB"
    PRINT_QUOTE_TTL_MINUTES: int = Field(default=15, ge=1)
    PAYMENT_EXPIRE_MINUTES: int = Field(default=15, ge=1)

    # ===== Ngưỡng cảnh báo UC-48 =====
    ALERT_REFUND_STAFF_24H_COUNT: int = Field(default=5, ge=1)
    ALERT_MFA_FAIL_1H_COUNT: int = Field(default=5, ge=1)

    # ===== Lưu trữ & ẩn danh (JOB-06, SRS §5.3) =====
    RETENTION_AUDIT_MONTHS: int = Field(default=24, ge=24)
    RETENTION_AI_CHAT_MONTHS: int = Field(default=12, ge=1)
    RETENTION_TICKET_MONTHS: int = Field(default=12, ge=1)
    RETENTION_PAYMENT_USER_MONTHS: int = Field(default=12, ge=1)
    ANONYMIZED_USER_ID: str = "00000000-0000-0000-0000-000000000000"

    # ===== Vận hành =====
    SEED_DEMO: bool = False
    SCHEDULER_ENABLED: bool = True
    IDEMPOTENCY_STALE_MINUTES: int = Field(default=15, ge=1)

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
    def _kiem_tra_bi_mat(self) -> Self:
        defaults = {
            "doi-chuoi-bi-mat-jwt-dai-it-nhat-32-ky-tu",
            "doi-token-noi-bo-be2-goi-be1",
            "dev-secret-chi-dung-khi-dev-doi-khi-chay-that",
            "dev-service-token",
        }
        weak = [
            name
            for name in ("JWT_SECRET", "SERVICE_TOKEN")
            if len(getattr(self, name).strip()) < 16 or getattr(self, name).strip() in defaults
        ]
        if weak:
            msg = "Cần bí mật riêng, khác mặc định cho: " + ", ".join(weak)
            if self.ENVIRONMENT in {"production", "prod"}:
                raise ValueError(msg)
            logging.getLogger(__name__).warning(msg)
        return self

    @field_validator("TRUSTED_PROXIES", "CORS_ORIGINS", mode="before")
    @classmethod
    def _tach(cls, v: object) -> list[str]:
        return _tach_danh_sach(v)

    @field_validator("DATABASE_URL")
    @classmethod
    def _driver_psycopg(cls, v: str) -> str:
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix) :]
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
