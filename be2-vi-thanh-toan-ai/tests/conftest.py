"""Cấu hình chung cho pytest của BE 2 (đặt biến môi trường TRƯỚC khi import app)."""

from __future__ import annotations

import os

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://smartlib_be2:smartlib_be2@localhost:5433/smartlib_be2_test",
)
os.environ.update(
    {
        "ENVIRONMENT": "test",
        "TRUSTED_PROXIES": "192.0.2.10/32",
        "JWT_SECRET": "test-secret-du-dai-cho-hs256-32-byte-be2",
        "SERVICE_TOKEN": "test-service-token-be2-du-dai",
        "STAFF_MFA_REQUIRED": "true",
        "STAFF_REFRESH_TOKEN_TTL": "12",
        "BE1_BASE_URL": "http://127.0.0.1:18000",
        "PAYMENT_MODE": "PER_JOB",
        "SCHEDULER_ENABLED": "false",
        "SEED_DEMO": "true",
    }
)
