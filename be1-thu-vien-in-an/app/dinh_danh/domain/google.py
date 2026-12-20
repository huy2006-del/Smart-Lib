"""Xác minh ID token Google (SQ-01) và đọc hồ sơ từ Google Directory."""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from typing import Protocol
from urllib.parse import quote

from app.core.loi import AppError

log = logging.getLogger("google")


@dataclass
class DanhTinhGoogle:
    sub: str
    email: str
    name: str


@dataclass
class HoSoDanhBa:
    full_name: str | None = None
    student_code: str | None = None
    group: str | None = None  # STUDENT, LECTURER, STAFF
    locked: bool = False
    graduated: bool = False


class XacMinhGoogle(Protocol):
    def xac_minh(self, id_token: str) -> DanhTinhGoogle: ...


class DanhBaGoogle(Protocol):
    def lay_ho_so(self, email: str) -> HoSoDanhBa | None: ...


class XacMinhGoogleThat:
    """Kiểm chữ ký, audience (client ID của 3 FE) và domain email của trường."""

    def __init__(self, client_ids: list[str], domain: str) -> None:
        self.client_ids = client_ids
        self.domain = domain

    def xac_minh(self, id_token: str) -> DanhTinhGoogle:
        from google.auth.transport import requests as g_requests
        from google.oauth2 import id_token as g_id_token

        try:
            p = g_id_token.verify_oauth2_token(id_token, g_requests.Request())
        except Exception:
            raise AppError(401, "GOOGLE_TOKEN_INVALID", "Token Google không hợp lệ")
        if self.client_ids and p.get("aud") not in self.client_ids:
            raise AppError(401, "GOOGLE_TOKEN_INVALID", "Token Google không dành cho ứng dụng này")
        if not p.get("sub") or not p.get("email") or not p.get("email_verified"):
            raise AppError(401, "GOOGLE_TOKEN_INVALID", "Token Google thiếu email")
        if self.domain and p.get("hd") != self.domain:
            raise AppError(401, "DOMAIN_NOT_ALLOWED", f"Chỉ chấp nhận tài khoản @{self.domain}")
        return DanhTinhGoogle(sub=p["sub"], email=p["email"].lower(), name=p.get("name") or p["email"])


class DanhBaRong:
    """Khi chưa có quyền Admin SDK: không đồng bộ gì, giữ dữ liệu hiện có."""

    def lay_ho_so(self, email: str) -> HoSoDanhBa | None:
        return None


class DanhBaGoogleThat:
    """Đọc Admin SDK Directory bằng service account ủy quyền toàn domain.

    Quy ước tạm (BRD mục 16 còn mở, cần nhà trường chốt):
    - Nhóm theo đơn vị tổ chức: orgUnitPath chứa /SinhVien → STUDENT, /GiangVien → LECTURER, còn lại STAFF.
    - Mã số sinh viên lấy từ externalIds type "organization" hoặc employeeId.
    - Tốt nghiệp: orgUnitPath chứa /TotNghiep.
    """

    def __init__(self, sa_json: str, admin_email: str) -> None:
        from google.oauth2 import service_account

        self.creds = service_account.Credentials.from_service_account_info(
            json.loads(sa_json),
            scopes=["https://www.googleapis.com/auth/admin.directory.user.readonly"],
            subject=admin_email,
        )

    def lay_ho_so(self, email: str) -> HoSoDanhBa | None:
        from google.auth.transport.requests import AuthorizedSession

        try:
            r = AuthorizedSession(self.creds).get(
                f"https://admin.googleapis.com/admin/directory/v1/users/{quote(email, safe='')}?projection=full",
                timeout=10,
            )
            r.raise_for_status()
            u = r.json()
        except Exception as e:
            log.warning("Không lấy được hồ sơ Google (%s)", type(e).__name__)
            return None
        ou = u.get("orgUnitPath", "")
        ext = next((x for x in u.get("externalIds", []) if x.get("type") in ("organization", "login_id")), None)
        return HoSoDanhBa(
            full_name=(u.get("name") or {}).get("fullName"),
            student_code=(ext or {}).get("value") or u.get("employeeId"),
            group="STUDENT"
            if re.search("sinhvien", ou, re.I)
            else "LECTURER"
            if re.search("giangvien", ou, re.I)
            else "STAFF",
            locked=bool(u.get("suspended")),
            graduated=bool(re.search("totnghiep", ou, re.I)),
        )
