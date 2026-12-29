"""Unit test thuần (không cần PostgreSQL) cho các hàm nghiệp vụ Tuần 2 (TV5)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest

from app.bang_gia_so_cai.domain.tinh_gia import (
    chuan_hoa_thoi_gian,
    kiem_tra_khoang_hieu_luc,
    kiem_tra_trung_quy_tac,
    tao_bao_gia,
    tinh_don_gia_mac_dinh,
)
from app.chung.be1_client import Be1Client
from app.cong_thanh_toan.api.thanh_toan_routes import (
    _crc16_ccitt,
    _tlv,
    tao_thong_tin_cong_thanh_toan,
    tao_vietqr_emvco,
)
from app.cong_thanh_toan.domain.quy_tac_hoan_tien import (
    DuLieuHoanTien,
    kiem_tra_hoan_tien,
    kiem_tra_so_tien_hoan_luy_ke,
    kiem_tra_vuot_han_muc_nhan_su,
)
from app.core.loi import AppError
from app.ho_tro_van_hanh.api.may_in_routes import kiem_tra_ma_qr

# ---------------------------------------------------------------------------
# 1. VietQR EMVCo & CRC16-CCITT
# ---------------------------------------------------------------------------


def test_crc16_ccitt_vector_chuan_va_tlv() -> None:
    assert _crc16_ccitt(b"123456789") == "29B1"
    assert _tlv("00", "01") == "000201"
    assert _tlv("54", "15000") == "540515000"


def test_tao_vietqr_emvco_va_cong_thanh_toan() -> None:
    qr = tao_vietqr_emvco(
        amount=15000,
        payment_ref="abcdef12-3456-7890-abcd-ef1234567890",
        description="In tài liệu Tiếng Việt!!!",
    )
    assert qr.startswith("000201010212")
    assert "5303704" in qr
    assert "540515000" in qr
    assert "5802VN" in qr
    assert qr[-8:-4] == "6304"
    assert qr[-4:] == _crc16_ccitt(qr[:-4].encode("utf-8"))

    # Mô tả toàn ký tự đặc biệt fallback về SMARTLIB
    qr_fallback = tao_vietqr_emvco(amount=5000, payment_ref="12345678-aaaa", description="@@@###")
    assert "SMARTLIB 12345678" in qr_fallback

    momo_url, momo_qr = tao_thong_tin_cong_thanh_toan(
        provider="MOMO",
        payment_ref="11111111-2222",
        amount=10000,
        description="Test MoMo",
    )
    assert "momo.vn" in momo_url
    assert momo_qr.startswith("000201010212")

    vqr_url, vqr_qr = tao_thong_tin_cong_thanh_toan(
        provider="VIETQR",
        payment_ref="11111111-2222",
        amount=10000,
        description="Test VietQR",
    )
    assert "img.vietqr.io" in vqr_url
    assert vqr_qr.startswith("000201010212")


# ---------------------------------------------------------------------------
# 2. Bảng giá & Báo giá (tinh_gia)
# ---------------------------------------------------------------------------


def test_kiem_tra_khoang_hieu_luc_va_chuan_hoa_thoi_gian() -> None:
    naive = datetime(2026, 5, 1, 0, 0, 0)
    aware = chuan_hoa_thoi_gian(naive)
    assert aware.tzinfo is UTC

    t0 = datetime(2026, 5, 1, 0, 0, 0, tzinfo=UTC)
    t1 = t0 + timedelta(days=30)
    kiem_tra_khoang_hieu_luc(t0, None)
    kiem_tra_khoang_hieu_luc(t0, t1)

    with pytest.raises(AppError) as e_eq:
        kiem_tra_khoang_hieu_luc(t0, t0)
    assert e_eq.value.status == 422
    assert e_eq.value.code == "INVALID_TIME_RANGE"

    with pytest.raises(AppError) as e_lt:
        kiem_tra_khoang_hieu_luc(t1, t0)
    assert e_lt.value.status == 422
    assert e_lt.value.code == "INVALID_TIME_RANGE"


def test_kiem_tra_trung_quy_tac_va_bao_gia() -> None:
    r1 = {"readerGroup": "STUDENT", "paperSize": "A4", "color": False, "sides": 1, "unitPrice": 500}
    r2 = {"readerGroup": "STUDENT", "paperSize": "A4", "color": False, "sides": 2, "unitPrice": 750}
    kiem_tra_trung_quy_tac([r1, r2])

    with pytest.raises(AppError) as exc:
        kiem_tra_trung_quy_tac([r1, {**r1, "unitPrice": 600}])
    assert exc.value.status == 422
    assert exc.value.code == "DUPLICATE_PRICE_RULE"

    assert tinh_don_gia_mac_dinh(user_group="STUDENT", paper_size="A4", color="BW", duplex=False) == 500
    assert tinh_don_gia_mac_dinh(user_group="LECTURER", paper_size="A3", color="COLOR", duplex=True) == 7200

    q = tao_bao_gia(
        user_id="u1",
        user_group="STUDENT",
        paper_size="A4",
        color="BW",
        duplex=False,
        paid_sheets=2,
        free_sheets=5,
    )
    assert q["billableSheets"] == 0
    assert q["total"] == 0

    with pytest.raises(AppError) as e_neg:
        tao_bao_gia(
            user_id="u1",
            user_group="STUDENT",
            paper_size="A4",
            color="BW",
            duplex=False,
            paid_sheets=-1,
        )
    assert e_neg.value.code == "INVALID_SHEETS"


# ---------------------------------------------------------------------------
# 3. Quy tắc hoàn tiền & Hạn mức nhân sự
# ---------------------------------------------------------------------------


def test_kiem_tra_so_tien_hoan_va_han_muc_nhan_su() -> None:
    assert (
        kiem_tra_so_tien_hoan_luy_ke(da_thanh_toan=10000, da_hoan_truoc_do=0, so_tien_moi=0) == "INVALID_REFUND_AMOUNT"
    )
    assert (
        kiem_tra_so_tien_hoan_luy_ke(da_thanh_toan=10000, da_hoan_truoc_do=6000, so_tien_moi=5000)
        == "REFUND_EXCEEDS_PAYMENT"
    )
    assert kiem_tra_so_tien_hoan_luy_ke(da_thanh_toan=10000, da_hoan_truoc_do=6000, so_tien_moi=4000) is None

    assert (
        kiem_tra_vuot_han_muc_nhan_su(
            so_tien_moi=15000, da_hoan_hom_nay=10000, han_muc_moi_lan=20000, han_muc_ngay=25000
        )
        is False
    )
    assert (
        kiem_tra_vuot_han_muc_nhan_su(so_tien_moi=21000, da_hoan_hom_nay=0, han_muc_moi_lan=20000, han_muc_ngay=50000)
        is True
    )
    assert (
        kiem_tra_vuot_han_muc_nhan_su(
            so_tien_moi=10000, da_hoan_hom_nay=16000, han_muc_moi_lan=20000, han_muc_ngay=25000
        )
        is True
    )
    assert (
        kiem_tra_vuot_han_muc_nhan_su(
            so_tien_moi=999999, da_hoan_hom_nay=999999, han_muc_moi_lan=None, han_muc_ngay=None
        )
        is False
    )

    ok_res = kiem_tra_hoan_tien(
        DuLieuHoanTien(
            job_status="COMPLETED",
            job_user_id="stu-1",
            amount_captured=20000,
            da_hoan=False,
            co_log_loi=True,
            so_tien_de_nghi=10000,
            nguoi_de_nghi="lib-1",
            nguoi_duyet_la_quan_tri=False,
            so_lan_hoan_30_ngay=0,
            tong_hoan_30_ngay=0,
            han_muc_so_lan=5,
            han_muc_so_tien=100000,
        )
    )
    assert ok_res == {"ok": True, "reasons": [], "can_admin": False}

    bad_res = kiem_tra_hoan_tien(
        DuLieuHoanTien(
            job_status="PENDING",
            job_user_id="lib-1",
            amount_captured=10000,
            da_hoan=True,
            co_log_loi=False,
            so_tien_de_nghi=15000,
            nguoi_de_nghi="lib-1",
            nguoi_duyet_la_quan_tri=False,
            so_lan_hoan_30_ngay=5,
            tong_hoan_30_ngay=100000,
            han_muc_so_lan=5,
            han_muc_so_tien=100000,
        )
    )
    assert bad_res["ok"] is False
    assert bad_res["can_admin"] is True
    assert {
        "JOB_NOT_FINISHED",
        "REFUND_ALREADY_DONE",
        "REFUND_EXCEEDS_JOB",
        "SELF_REFUND",
        "NEEDS_ADMIN_NO_ERROR_LOG",
        "NEEDS_ADMIN_READER_LIMIT",
    }.issubset(set(bad_res["reasons"]))


# ---------------------------------------------------------------------------
# 4. Kiểm tra mã QR máy in SLP1.*
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("qr", ["SLP1.CS1-T1-01", "SLP1.A1_b.2", "SLP1.00"])
def test_kiem_tra_ma_qr_hop_le(qr: str) -> None:
    assert kiem_tra_ma_qr(qr) == qr


@pytest.mark.parametrize("bad_qr", ["", "QR.01", "slp1.CS1-01", "SLP1.", "SLP1.A", "SLP1.CS1 01", "SLP1.-BAD"])
def test_kiem_tra_ma_qr_khong_hop_le(bad_qr: str) -> None:
    with pytest.raises(AppError) as exc:
        kiem_tra_ma_qr(bad_qr)
    assert exc.value.status == 422
    assert exc.value.code == "INVALID_PRINTER_QR"


# ---------------------------------------------------------------------------
# 5. Be1Client retry & wrapper logic
# ---------------------------------------------------------------------------


def _fake_response(status_code: int, body: dict[str, Any] | None = None) -> httpx.Response:
    req = httpx.Request("GET", "http://be1.test/internal/test")
    if body is None:
        return httpx.Response(status_code, request=req)
    return httpx.Response(status_code, json=body, request=req)


def test_be1_client_retry_get_va_post_idempotent(monkeypatch: pytest.MonkeyPatch) -> None:
    client = Be1Client(base_url="http://be1.test", service_token="tok-123", timeout=2.0)

    # 1. GET gặp 503 rồi 200 -> retry 1 lần và thành công
    calls: list[dict[str, Any]] = []
    responses: list[Any] = [
        _fake_response(503, {"code": "TEMP_DOWN", "message": "busy"}),
        _fake_response(200, {"id": "u1", "ok": True}),
    ]

    def _mock_request(method: str, url: str, **kwargs: Any) -> httpx.Response:
        calls.append({"method": method, "url": url, **kwargs})
        nxt = responses.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt

    monkeypatch.setattr(httpx, "request", _mock_request)
    res = client.get_user_internal("u1", request_id="rid-1")
    assert res == {"id": "u1", "ok": True}
    assert len(calls) == 2
    assert calls[0]["headers"]["X-Service-Token"] == "tok-123"
    assert calls[0]["headers"]["X-Request-Id"] == "rid-1"

    # 2. GET gặp TransportError 1 lần rồi thành công
    calls.clear()
    responses[:] = [
        httpx.ConnectError("refused"),
        _fake_response(200, {"jobId": "j1"}),
    ]
    assert client.get_print_job_internal("j1") == {"jobId": "j1"}
    assert len(calls) == 2

    # 3. GET gặp TransportError liên tiếp -> 503 BE1_UNAVAILABLE
    calls.clear()
    responses[:] = [httpx.ConnectError("down"), httpx.ConnectError("down")]
    with pytest.raises(AppError) as e_down:
        client.get_user_internal("u1")
    assert e_down.value.status == 503
    assert e_down.value.code == "BE1_UNAVAILABLE"
    assert len(calls) == 2

    # 4. POST KHÔNG có idempotency_key -> KHÔNG retry khi 503
    calls.clear()
    responses[:] = [_fake_response(503, {"code": "BE1_BUSY", "message": "busy"})]
    with pytest.raises(AppError) as e_no_retry:
        client.notify_print_job_payment_failed("j1", "pay-1")
    assert e_no_retry.value.status == 503
    assert e_no_retry.value.code == "BE1_BUSY"
    assert len(calls) == 1

    # 5. POST CÓ idempotency_key -> retry 1 lần khi 502/504 và thành công
    calls.clear()
    responses[:] = [
        _fake_response(502, {"code": "BAD_GATEWAY", "message": "gw"}),
        _fake_response(200, {"recorded": True}),
    ]
    r_post = client.record_print_job_refund(
        "j1",
        amount=5000,
        reason="Kẹt giấy",
        requested_by="lib-1",
        approved_by="adm-1",
        idempotency_key="idem-1",
        request_id="rid-2",
    )
    assert r_post == {"recorded": True}
    assert len(calls) == 2
    assert calls[0]["headers"]["Idempotency-Key"] == "idem-1"

    # 6. Lỗi 422 không retry và truyền nguyên code/details
    calls.clear()
    responses[:] = [_fake_response(422, {"code": "INVALID_JOB", "message": "bad", "details": {"field": "jobId"}})]
    with pytest.raises(AppError) as e_422:
        client.check_print_job_refund("j1", requested_by="lib-1", amount=5000)
    assert e_422.value.status == 422
    assert e_422.value.code == "INVALID_JOB"
    assert e_422.value.details == {"field": "jobId"}
    assert len(calls) == 1

    # 7. post_internal_callback chặn path không bắt đầu bằng /internal/
    with pytest.raises(AppError) as e_path:
        client.post_internal_callback("/public/hack", {"a": 1})
    assert e_path.value.status == 400
    assert e_path.value.code == "INVALID_CALLBACK_PATH"

    # 8. Các wrapper còn lại gọi đúng đường dẫn
    calls.clear()
    responses[:] = [
        _fake_response(200, {"ok": 1}),
        _fake_response(200, {"ok": 2}),
        _fake_response(200, {"ok": 3}),
        _fake_response(200, {"ok": 4}),
    ]
    assert client.notify_print_job_payment_succeeded("j1", "p1", 1000, idempotency_key="k1") == {"ok": 1}
    assert client.notify_fine_payment_succeeded("f1", "p2", 2000, idempotency_key="k2") == {"ok": 2}
    assert client.send_printer_events([{"event": "DONE"}], idempotency_key="k3") == {"ok": 3}
    assert client.post_internal_callback("/internal/custom", {"x": 1}, idempotency_key="k4") == {"ok": 4}
    assert [c["url"] for c in calls] == [
        "http://be1.test/internal/payments/print-jobs/j1/succeeded",
        "http://be1.test/internal/payments/fines/f1/succeeded",
        "http://be1.test/internal/print-jobs/events",
        "http://be1.test/internal/custom",
    ]
