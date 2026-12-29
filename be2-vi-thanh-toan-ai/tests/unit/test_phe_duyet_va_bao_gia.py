"""Unit test quy tắc phân quyền phê duyệt, chuẩn hóa audit và tính đơn giá in (không cần DB)."""

from __future__ import annotations

from app.bang_gia_so_cai.domain.tinh_gia import tinh_don_gia_mac_dinh
from app.ho_tro_van_hanh.domain.audit_service import chuan_hoa_payload
from app.ho_tro_van_hanh.domain.phe_duyet_service import vai_tro_duoc_duyet


def test_vai_tro_duoc_duyet() -> None:
    assert vai_tro_duoc_duyet("ADMIN", "REFUND_OVER_LIMIT") is True
    assert vai_tro_duoc_duyet("ADMIN", "WAIVE_FINE") is True
    assert vai_tro_duoc_duyet("ACCOUNTANT", "REFUND_OVER_LIMIT") is True
    assert vai_tro_duoc_duyet("ACCOUNTANT", "WAIVE_FINE") is False
    assert vai_tro_duoc_duyet("LIBRARIAN", "REFUND_OVER_LIMIT") is False


def test_chuan_hoa_payload_audit_khop_be1() -> None:
    p = chuan_hoa_payload(
        actor_id="11111111-1111-4111-8111-111111111111",
        action="STAFF_LOGIN",
        target_type="USER",
        target_id="u-01",
        ip="127.0.0.1",
        idempotency_key="outbox-123",
        source_service="BE1",
    )
    assert p["staff_id"] == "11111111-1111-4111-8111-111111111111"
    assert p["actor_ref"] is None
    assert p["target_ref"] == "USER:u-01"
    assert p["idempotency_key"] == "outbox-123"

    p_sys = chuan_hoa_payload(actor_id="system-cron", action="JOB_RUN", target_ref="job:JOB-06")
    assert p_sys["staff_id"] is None
    assert p_sys["actor_ref"] == "system-cron"


def test_cong_thuc_don_gia_mac_dinh_khop_be1_fake() -> None:
    assert tinh_don_gia_mac_dinh(user_group="STUDENT", paper_size="A4", color="BW", duplex=False) == 500
    assert tinh_don_gia_mac_dinh(user_group="STUDENT", paper_size="A4", color="COLOR", duplex=False) == 2000
    assert tinh_don_gia_mac_dinh(user_group="STUDENT", paper_size="A3", color="BW", duplex=False) == 1000
    assert tinh_don_gia_mac_dinh(user_group="STUDENT", paper_size="A4", color="BW", duplex=True) == 750
    assert tinh_don_gia_mac_dinh(user_group="LECTURER", paper_size="A4", color="BW", duplex=False) == 600
