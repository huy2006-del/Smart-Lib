"""Unit test cho DichVuThongBao (Người 5): FCM HTTP v1, APNs JWT ES256, hủy token chết và trả lỗi cho nơi gọi."""

from __future__ import annotations

from typing import Any

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from app.chung.thong_bao import CauHinhThongBao, DichVuThongBao, ThongBaoDay, ThongBaoLoi


def _tao_khoa_es256() -> tuple[str, Any]:
    priv = ec.generate_private_key(ec.SECP256R1())
    pem = priv.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()
    return pem, priv.public_key()


def _resp(status: int, text: str = "{}") -> httpx.Response:
    return httpx.Response(status, text=text, request=httpx.Request("POST", "https://example.invalid"))


def test_gui_fcm_thanh_cong() -> None:
    sent: list[dict[str, Any]] = []

    def fake_post(url: str, *, json: Any, headers: dict[str, str], timeout: int) -> httpx.Response:
        sent.append({"url": url, "json": json, "headers": headers, "timeout": timeout})
        return _resp(200, '{"name": "projects/p/messages/1"}')

    svc = DichVuThongBao(
        CauHinhThongBao(mode="real", fcm_project_id="smartlib-prod"),
        lay_thiet_bi=lambda _: [{"platform": "FCM", "token": "fcm-tok-1"}],
        vo_hieu_hoa_token=lambda _: None,
        http_post=fake_post,
        lay_fcm_token=lambda: "oauth-token-123",
    )
    tb = ThongBaoDay("u1", "DUE_1D", "Sách sắp đến hạn", "Mở app để xem", {"loan_id": "L1"})
    svc.gui(tb)

    assert len(sent) == 1
    assert sent[0]["url"] == "https://fcm.googleapis.com/v1/projects/smartlib-prod/messages:send"
    assert sent[0]["headers"]["Authorization"] == "Bearer oauth-token-123"
    assert sent[0]["json"]["message"]["token"] == "fcm-tok-1"
    assert sent[0]["json"]["message"]["data"] == {"kind": "DUE_1D", "loan_id": "L1"}
    assert svc.da_gui == [tb]


def test_gui_fcm_unregistered_vo_hieu_hoa_va_bao_loi() -> None:
    disabled: list[str] = []

    svc = DichVuThongBao(
        CauHinhThongBao(mode="real", fcm_project_id="smartlib-prod"),
        lay_thiet_bi=lambda _: [{"platform": "FCM", "token": "dead-fcm"}],
        vo_hieu_hoa_token=disabled.append,
        http_post=lambda *a, **k: _resp(404, '{"error": {"status": "UNREGISTERED"}}'),
        lay_fcm_token=lambda: "oauth-token-123",
    )
    with pytest.raises(ThongBaoLoi) as exc:
        svc.gui(ThongBaoDay("u1", "DUE_3D", "Nhắc hạn", "Nội dung"))
    assert disabled == ["dead-fcm"]
    assert len(exc.value.errors) == 1


def test_gui_apns_ky_jwt_es256_va_vo_hieu_hoa_khi_410() -> None:
    pem, pub = _tao_khoa_es256()
    sent: list[dict[str, Any]] = []

    def fake_post(url: str, *, json: Any, headers: dict[str, str], timeout: int) -> httpx.Response:
        sent.append({"url": url, "json": json, "headers": headers})
        return _resp(200)

    cfg = CauHinhThongBao(
        mode="real",
        apns_key_id="KEY123",
        apns_team_id="TEAM456",
        apns_bundle_id="vn.uth.smartlib",
        apns_private_key=pem,
        apns_use_sandbox=True,
    )
    svc = DichVuThongBao(
        cfg,
        lay_thiet_bi=lambda _: [{"platform": "APNS", "token": "apns-tok-1"}],
        vo_hieu_hoa_token=lambda _: None,
        http_post=fake_post,
    )
    svc.gui(ThongBaoDay("u1", "PRINT_PAID", "Đã thanh toán", "Quét QR tại máy", {"job_id": "J1"}))

    assert sent[0]["url"] == "https://api.sandbox.push.apple.com/3/device/apns-tok-1"
    assert sent[0]["headers"]["apns-topic"] == "vn.uth.smartlib"
    assert sent[0]["headers"]["apns-push-type"] == "alert"
    bearer = sent[0]["headers"]["authorization"].removeprefix("bearer ")
    claims = jwt.decode(bearer, pub, algorithms=["ES256"])
    assert claims["iss"] == "TEAM456"
    assert jwt.get_unverified_header(bearer)["kid"] == "KEY123"
    assert sent[0]["json"]["aps"]["alert"]["title"] == "Đã thanh toán"

    # Kiểm 410 Unregistered tự vô hiệu hóa token và trả lỗi cho nơi gọi
    disabled: list[str] = []
    svc_fail = DichVuThongBao(
        cfg,
        lay_thiet_bi=lambda _: [{"platform": "APNS", "token": "dead-apns"}],
        vo_hieu_hoa_token=disabled.append,
        http_post=lambda *a, **k: _resp(410, '{"reason": "Unregistered"}'),
    )
    with pytest.raises(ThongBaoLoi):
        svc_fail.gui(ThongBaoDay("u1", "PRINT_PAID", "T", "B"))
    assert disabled == ["dead-apns"]


def test_gui_thieu_cau_hinh_hoac_loi_mang_tra_loi() -> None:
    svc_no_cfg = DichVuThongBao(
        CauHinhThongBao(mode="real"),
        lay_thiet_bi=lambda _: [{"platform": "FCM", "token": "t1"}],
        vo_hieu_hoa_token=lambda _: None,
    )
    with pytest.raises(ThongBaoLoi):
        svc_no_cfg.gui(ThongBaoDay("u1", "OVERDUE", "T", "B"))

    def net_err(*a: Any, **k: Any) -> httpx.Response:
        raise httpx.ConnectError("mất kết nối")

    svc_net = DichVuThongBao(
        CauHinhThongBao(mode="real", fcm_project_id="p"),
        lay_thiet_bi=lambda _: [{"platform": "FCM", "token": "t1"}],
        vo_hieu_hoa_token=lambda _: None,
        http_post=net_err,
        lay_fcm_token=lambda: "tok",
    )
    with pytest.raises(ThongBaoLoi):
        svc_net.gui(ThongBaoDay("u1", "OVERDUE", "T", "B"))
