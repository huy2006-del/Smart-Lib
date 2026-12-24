"""Thông báo đẩy (FCM HTTP v1 / APNs). Nội dung chung, không chứa dữ liệu nhạy cảm (BRD 10.1), ví dụ không ghi tên sách.

Chế độ:
- fake (mặc định dev/test): ghi vào danh sách `da_gui` và log.
- real: đọc token thiết bị đang hoạt động của người dùng, gửi thật sang FCM (Android) và APNs (iOS),
  tự vô hiệu hóa token không còn hợp lệ (FCM 404/UNREGISTERED, APNs 410), và báo lỗi `ThongBaoLoi` cho nơi gọi khi gửi hỏng.
"""

from __future__ import annotations

import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx
import jwt

from app.core.db import db

log = logging.getLogger("thong_bao")

FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"


class ThongBaoLoi(Exception):
    """Lỗi khi gửi thông báo đẩy sang FCM/APNs."""

    def __init__(self, message: str, errors: list[dict[str, Any]] | None = None) -> None:
        super().__init__(message)
        self.errors = errors or []


@dataclass
class ThongBaoDay:
    user_id: str
    kind: str
    title: str
    body: str
    data: dict[str, str] = field(default_factory=dict)


@dataclass
class CauHinhThongBao:
    mode: str = "fake"  # fake | real
    fcm_project_id: str = ""
    fcm_sa_json: str = ""
    apns_key_id: str = ""
    apns_team_id: str = ""
    apns_bundle_id: str = ""
    apns_private_key: str = ""
    apns_use_sandbox: bool = True


def _doc_thiet_bi_mac_dinh(user_id: str) -> list[dict[str, Any]]:
    return db.many(
        "SELECT platform, token FROM device_token WHERE user_id = :u AND active = true",
        {"u": user_id},
    )


def _vo_hieu_hoa_mac_dinh(token: str) -> None:
    db.exec("UPDATE device_token SET active = false, updated_at = now() WHERE token = :t", {"t": token})


class DichVuThongBao:
    def __init__(
        self,
        cau_hinh: CauHinhThongBao | None = None,
        *,
        lay_thiet_bi: Callable[[str], list[dict[str, Any]]] | None = None,
        vo_hieu_hoa_token: Callable[[str], None] | None = None,
        http_post: Callable[..., httpx.Response] | None = None,
        lay_fcm_token: Callable[[], str] | None = None,
    ) -> None:
        self.cau_hinh = cau_hinh or CauHinhThongBao()
        self.da_gui: list[ThongBaoDay] = []
        self._lay_thiet_bi = lay_thiet_bi or _doc_thiet_bi_mac_dinh
        self._vo_hieu_hoa = vo_hieu_hoa_token or _vo_hieu_hoa_mac_dinh
        self._http_post = http_post or httpx.post
        self._lay_fcm_token = lay_fcm_token
        self._fcm_creds: Any = None
        self._apns_jwt: tuple[str, float] | None = None

    def _fcm_access_token(self) -> str:
        if self._lay_fcm_token is not None:
            return self._lay_fcm_token()
        if not self.cau_hinh.fcm_project_id or not self.cau_hinh.fcm_sa_json:
            raise ThongBaoLoi("Thiếu cấu hình FCM_PROJECT_ID hoặc FCM_SA_JSON")
        if self._fcm_creds is None:
            from google.oauth2 import service_account

            self._fcm_creds = service_account.Credentials.from_service_account_info(
                json.loads(self.cau_hinh.fcm_sa_json),
                scopes=[FCM_SCOPE],
            )
        if not self._fcm_creds.valid:
            from google.auth.transport.requests import Request as GoogleRequest

            self._fcm_creds.refresh(GoogleRequest())
        return str(self._fcm_creds.token)

    def _apns_bearer_token(self) -> str:
        c = self.cau_hinh
        if not c.apns_key_id or not c.apns_team_id or not c.apns_bundle_id or not c.apns_private_key:
            raise ThongBaoLoi("Thiếu cấu hình APNs (APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID, APNS_PRIVATE_KEY)")
        now = time.time()
        # APNs cho phép dùng lại JWT tối đa 60 phút; làm mới sau 45 phút
        if self._apns_jwt and now - self._apns_jwt[1] < 2700:
            return self._apns_jwt[0]
        token = jwt.encode(
            {"iss": c.apns_team_id, "iat": int(now)},
            c.apns_private_key,
            algorithm="ES256",
            headers={"kid": c.apns_key_id},
        )
        self._apns_jwt = (token, now)
        return token

    def _gui_fcm(self, device_token: str, tb: ThongBaoDay) -> None:
        access_token = self._fcm_access_token()
        url = f"https://fcm.googleapis.com/v1/projects/{self.cau_hinh.fcm_project_id}/messages:send"
        payload = {
            "message": {
                "token": device_token,
                "notification": {"title": tb.title, "body": tb.body},
                "data": {"kind": tb.kind, **{k: str(v) for k, v in tb.data.items()}},
            }
        }
        try:
            resp = self._http_post(
                url,
                json=payload,
                headers={"Authorization": f"Bearer {access_token}"},
                timeout=10,
            )
        except httpx.HTTPError as e:
            raise ThongBaoLoi(f"Lỗi kết nối FCM: {e}") from e
        if resp.status_code >= 400:
            text = resp.text
            if resp.status_code == 404 or "UNREGISTERED" in text:
                self._vo_hieu_hoa(device_token)
            raise ThongBaoLoi(f"FCM từ chối ({resp.status_code}): {text}")

    def _gui_apns(self, device_token: str, tb: ThongBaoDay) -> None:
        bearer = self._apns_bearer_token()
        host = "api.sandbox.push.apple.com" if self.cau_hinh.apns_use_sandbox else "api.push.apple.com"
        url = f"https://{host}/3/device/{device_token}"
        payload = {
            "aps": {"alert": {"title": tb.title, "body": tb.body}, "sound": "default"},
            "kind": tb.kind,
            **{k: str(v) for k, v in tb.data.items()},
        }
        headers = {
            "authorization": f"bearer {bearer}",
            "apns-topic": self.cau_hinh.apns_bundle_id,
            "apns-push-type": "alert",
        }
        try:
            resp = self._http_post(url, json=payload, headers=headers, timeout=10)
        except httpx.HTTPError as e:
            raise ThongBaoLoi(f"Lỗi kết nối APNs: {e}") from e
        if resp.status_code >= 400:
            if resp.status_code == 410 or "Unregistered" in resp.text:
                self._vo_hieu_hoa(device_token)
            raise ThongBaoLoi(f"APNs từ chối ({resp.status_code}): {resp.text}")

    def gui(self, tb: ThongBaoDay) -> None:
        if self.cau_hinh.mode != "real":
            self.da_gui.append(tb)
            if len(self.da_gui) > 1000:
                self.da_gui.pop(0)
            log.info("[%s] → %s: %s", tb.kind, tb.user_id, tb.title)
            return

        devices = self._lay_thiet_bi(tb.user_id)
        if not devices:
            log.info("[%s] → %s: không có thiết bị đăng ký", tb.kind, tb.user_id)
            return

        errors: list[dict[str, Any]] = []
        for dev in devices:
            platform = str(dev["platform"]).upper()
            token = str(dev["token"])
            try:
                if platform == "FCM":
                    self._gui_fcm(token, tb)
                elif platform == "APNS":
                    self._gui_apns(token, tb)
                else:
                    errors.append({"platform": platform, "error": "UNSUPPORTED_PLATFORM"})
            except ThongBaoLoi as e:
                log.warning("Gửi %s tới %s lỗi: %s", platform, tb.user_id, e)
                errors.append({"platform": platform, "token": token[:12], "error": str(e)})
        if errors:
            raise ThongBaoLoi(f"Gửi thông báo đẩy thất bại ({len(errors)}/{len(devices)} thiết bị)", errors)
        self.da_gui.append(tb)
        if len(self.da_gui) > 1000:
            self.da_gui.pop(0)
