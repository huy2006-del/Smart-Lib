"""Xác thực và phân quyền dùng chung.

Mặc định mọi endpoint cần access token của người dùng. Phân quyền xử lý ở BE theo vai trò và cơ sở
(BRD mục 3), không dựa vào FE ẩn nút. Mọi nhân sự bắt buộc 2FA (BRD v1.1 mục 8).

Cách dùng trong router:
    u: NguoiDung                      # bạn đọc hoặc nhân sự đã đăng nhập
    u: NhanSuChuaCan2FA               # nhân sự đang thiết lập / nhập mã 2FA
    u = Depends(can_vai_tro("LIBRARIAN"))   # chỉ nhân sự có vai trò (ADMIN luôn được)
    dependencies=[Depends(dich_vu)]   # BE 2 gọi, header X-Service-Token
"""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Annotated, Any, Literal

import jwt
from fastapi import Depends, Header, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_co_quyen
from app.core.mang import chuan_ip, ip_trong_cidr
from app.core.thoi_gian import bay_gio

_bearer = HTTPBearer(auto_error=False)
Bearer = Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]

VaiTro = Literal["LIBRARIAN", "ADMIN", "SUPPORT_L2", "ACCOUNTANT"]
NhomBanDoc = Literal["STUDENT", "LECTURER", "STAFF"]


@dataclass
class AuthUser:
    id: str
    group: str
    role: str | None = None
    # Cơ sở nhân sự được phép thao tác. Quản trị: rỗng = tất cả
    campus_ids: list[str] = field(default_factory=list)
    # CIDR được phép đăng nhập (nhân sự). Rỗng = không giới hạn
    networks: list[str] = field(default_factory=list)
    mfa: bool = False
    token_version: int | None = None
    staff_since: int | None = None


def bam_sha256(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def ky_token(payload: dict[str, Any], ttl: timedelta) -> str:
    now = bay_gio()
    return jwt.encode({**payload, "iat": now, "exp": now + ttl}, settings.JWT_SECRET, algorithm="HS256")


def giai_token(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise AppError(401, "TOKEN_INVALID", "Phiên đăng nhập hết hạn hoặc không hợp lệ")


def ip_client(req: Request) -> str:
    """Tin chuỗi chuyển tiếp tới đúng ranh giới proxy đã cấu hình."""

    def trusted(ip: str) -> bool:
        return any(ip_trong_cidr(ip, n) for n in settings.TRUSTED_PROXIES)

    peer = chuan_ip(req.client.host if req.client else None)
    if not trusted(peer):
        return peer
    for value in reversed(req.headers.getlist("x-forwarded-for")):
        for hop in reversed(value.split(",")):
            ip = chuan_ip(hop.strip())
            if not trusted(ip):
                return ip
    # Không có địa chỉ client đáng tin, không cấp quyền theo IP proxy.
    return ""


def co_quyen_co_so(u: AuthUser, campus_id: Any) -> bool:
    """Nhân sự có được thao tác trên cơ sở này không (quản trị, hỗ trợ, kế toán: mọi cơ sở)."""
    if u.role in ("ADMIN", "SUPPORT_L2", "ACCOUNTANT"):
        return True
    return bool(u.role) and str(campus_id) in u.campus_ids


def nhan_su_hien_tai(user_id: str) -> dict[str, Any] | None:
    """Đọc quyền, phạm vi và phiên bản trong cùng một snapshot."""
    return db.one(
        """
        SELECT s.role, s.allowed_networks, u.token_version, u.status,
            ARRAY(SELECT campus_id::text FROM staff_campus_scope WHERE user_id=s.user_id) AS campus_ids
        FROM staff_account s JOIN app_user u ON u.id=s.user_id WHERE s.user_id=:u
    """,
        {"u": user_id},
    )


def kiem_phien_nhan_su(p: dict[str, Any], staff: dict[str, Any] | None) -> int:
    since = p.get("staff_since")
    now = int(bay_gio().timestamp())
    if (
        not staff
        or staff["status"] != "ACTIVE"
        or staff["token_version"] != p.get("ver")
        or not isinstance(since, int)
        or not 0 <= now - since < settings.STAFF_REFRESH_TOKEN_TTL * 3600
    ):
        raise AppError(401, "TOKEN_INVALID", "Phiên nhân sự hết hạn hoặc đã bị thu hồi")
    return since


def _doc_user(req: Request, cred: HTTPAuthorizationCredentials | None, pre_mfa: bool) -> tuple[AuthUser, bool]:
    token = cred.credentials if cred else ""
    if not token:
        raise AppError(401, "UNAUTHORIZED", "Chưa đăng nhập")
    p = giai_token(token)
    if p.get("typ") != "access":
        raise AppError(401, "TOKEN_INVALID", "Sai loại token")
    u = AuthUser(id=p["sub"], group=p.get("grp", "STUDENT"))
    if "mfa" in p or "role" in p:
        staff = nhan_su_hien_tai(u.id)
        u.staff_since = kiem_phien_nhan_su(p, staff)
        assert staff
        u.token_version = staff["token_version"]
        u.role = staff["role"]
        u.campus_ids = staff["campus_ids"]
        u.networks = staff["allowed_networks"]
        u.mfa = bool(p.get("mfa"))
    else:
        row = db.one("SELECT status, token_version FROM app_user WHERE id = :u", {"u": u.id})
        if not row or row["status"] == "ANONYMIZED" or ("ver" in p and row["token_version"] != p.get("ver")):
            raise AppError(401, "TOKEN_INVALID", "Phiên đăng nhập hết hạn hoặc đã bị thu hồi")
        u.token_version = row["token_version"]
    # Hạn chế nơi đăng nhập của nhân sự (mạng nội bộ cơ sở)
    if u.role and u.networks and not any(ip_trong_cidr(ip_client(req), n) for n in u.networks):
        raise khong_co_quyen("Tài khoản nhân sự chỉ dùng được trong mạng của cơ sở")
    chua_2fa = bool(u.role) and settings.STAFF_MFA_REQUIRED and not u.mfa and not pre_mfa
    return u, chua_2fa


def lay_nguoi_dung(req: Request, cred: Bearer) -> AuthUser:
    u, chua_2fa = _doc_user(req, cred, pre_mfa=False)
    if chua_2fa:
        # Nhân sự chưa qua 2FA chỉ dùng được chức năng bạn đọc của chính mình
        u.role = None
        u.campus_ids = []
    return u


def lay_nhan_su_chua_2fa(req: Request, cred: Bearer) -> AuthUser:
    u, _ = _doc_user(req, cred, pre_mfa=True)
    return u


def can_vai_tro(*roles: str) -> Any:
    """Chỉ nhân sự có một trong các vai trò. ADMIN luôn được phép."""

    def dep(req: Request, cred: Bearer) -> AuthUser:
        u, chua_2fa = _doc_user(req, cred, pre_mfa=False)
        if chua_2fa:
            raise AppError(401, "MFA_REQUIRED", "Tài khoản nhân sự cần xác thực hai lớp trước khi thao tác")
        if not u.role:
            raise khong_co_quyen()
        if u.role != "ADMIN" and u.role not in roles:
            raise khong_co_quyen()
        return u

    return Depends(dep)


def dich_vu(x_service_token: Annotated[str | None, Header()] = None) -> None:
    """Endpoint nội bộ cho BE 2 gọi."""
    if not x_service_token or not hmac.compare_digest(x_service_token, settings.SERVICE_TOKEN):
        raise AppError(401, "UNAUTHORIZED", "Sai token dịch vụ")


NguoiDung = Annotated[AuthUser, Depends(lay_nguoi_dung)]
NhanSuChuaCan2FA = Annotated[AuthUser, Depends(lay_nhan_su_chua_2fa)]
IpClient = Annotated[str, Depends(ip_client)]
