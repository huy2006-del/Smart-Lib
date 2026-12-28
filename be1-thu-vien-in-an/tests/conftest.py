"""Cấu hình chung cho pytest.

Biến môi trường đặt TRƯỚC khi import app: DB test riêng, BE 2 giả, kho file trong RAM, tắt bộ lập lịch.
Test đầu cuối (thư mục e2e, đánh dấu `db`) cần PostgreSQL: chạy `docker compose up -d db` hoặc đặt TEST_DATABASE_URL.
"""

from __future__ import annotations

import os

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://smartlib:smartlib@localhost:5432/smartlib_be1_test"
)
os.environ.update(
    {
        "ENVIRONMENT": "test",
        # Seed chưa có dải Wi-Fi. Khi đã đặt CIDR, test vẫn phải đi đúng mạng.
        "ALLOW_ANY_NETWORK_IN_DEV": "true",
        "TRUSTED_PROXIES": "192.0.2.10/32",
        "BE2_MODE": "fake",
        "STORAGE_MODE": "memory",
        "AUTH_DEV_LOGIN": "true",
        "SCHEDULER_ENABLED": "false",
        "JWT_SECRET": "test-secret-du-dai-cho-hs256-32-byte",
        "MFA_ENC_KEY": "test-mfa-enc-key-du-dai-cho-aes256-32-byte",
        "SERVICE_TOKEN": "test-service-token",
        "PUSH_MODE": "fake",
        "CLAMAV_HOST": "",
        "SOFFICE_BIN": "",
        "ILS_MODE": "NONE",
        "PAYMENT_MODE": "PER_JOB",
        # Kịch bản in đầu cuối cần cả phần miễn phí lẫn phần trả tiền trong cùng luồng nên giữ quy tắc hẹp
        # (chỉ sinh viên, chỉ A4 đen trắng). Quy tắc thật đã chốt (mọi bạn đọc, mọi loại in) test ở tests/unit/test_cau_hinh.py.
        "FREE_SHEETS_GROUPS": "STUDENT",
        "FREE_SHEETS_ONLY_A4_BW": "true",
    }
)
