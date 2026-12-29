"""Xác thực & phân quyền BE 2: đọc đúng JWT do BE 1 cấp + xác thực X-Service-Token nội bộ.

Khớp claim JWT BE 1: typ="access", sub, grp, role, cps (campus_ids), nets (allowed_networks), mfa, ver, staff_since.
- Nhân sự bắt buộc 2FA (`mfa=True`), nếu chưa qua 2FA trả 401 MFA_REQUIRED.
- Phiên nhân sự tối đa `STAFF_REFRESH_TOKEN_TTL` giờ (12h theo BRD v1.1).
- Nhân sự có danh sách CIDR `nets` chỉ được gọi từ dải IP cho phép.
"""

from __future__ import annotations

import hmac
from dataclasses import dataclass, field
from typing import Annotated, Any

import jwt
from fastapi import Depends, Header, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings
from app.core.loi import AppError, khong_co_quyen
from app.core.mang import chuan_ip, ip_trong_cidr
from app.core.thoi_gian import bay_gio

_bearer = HTTPBearer(auto_error=False)
Bearer = Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]


@dataclass
class AuthUser:
    id: str
    group: str = "STUDENT"
    role: str | None = None
    campus_ids: list[str] = field(default_factory=list)
    networks: list[str] = field(default_factory=list)
    mfa: bool = False
    token_version: int | None = None
    staff_since: int | None = None


@dataclass
class CallerContext:
    user: AuthUser | None = None
    is_internal_service: bool = False


def giai_token(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise AppError(401, "TOKEN_INVALID", "Phiên đăng nhập hết hạn hoặc không hợp lệ")


def ip_client(req: Request) -> str:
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
    return ""


def _kiem_tra_token_dich_vu(x_service_token: str | None) -> bool:
    if not x_service_token:
        return False
    return hmac.compare_digest(x_service_token, settings.SERVICE_TOKEN)


def _doc_user(req: Request, cred: HTTPAuthorizationCredentials | None) -> tuple[AuthUser, bool]:
    token = cred.credentials if cred else ""
    if not token:
        raise AppError(401, "UNAUTHORIZED", "Chưa đăng nhập")
    p = giai_token(token)
    if p.get("typ") != "access":
        raise AppError(401, "TOKEN_INVALID", "Sai loại token")
    sub = p.get("sub")
    if not sub:
        raise AppError(401, "TOKEN_INVALID", "Thiếu định danh người dùng trong token")

    u = AuthUser(
        id=str(sub),
        group=str(p.get("grp", "STUDENT")),
        role=p.get("role"),
        campus_ids=[str(c) for c in (p.get("cps") or [])],
        networks=[str(n) for n in (p.get("nets") or [])],
        mfa=bool(p.get("mfa", False)),
        token_version=p.get("ver"),
        staff_since=p.get("staff_since"),
    )

    if u.role is not None or "mfa" in p:
        since = p.get("staff_since")
        now = int(bay_gio().timestamp())
        if not isinstance(since, int) or not (0 <= now - since < settings.STAFF_REFRESH_TOKEN_TTL * 3600):
            raise AppError(401, "TOKEN_INVALID", "Phiên nhân sự hết hạn hoặc không hợp lệ")

    if u.role and u.networks and not any(ip_trong_cidr(ip_client(req), n) for n in u.networks):
        raise khong_co_quyen("Tài khoản nhân sự chỉ dùng được trong mạng của cơ sở")

    chua_2fa = bool(u.role) and settings.STAFF_MFA_REQUIRED and not u.mfa
    return u, chua_2fa


def lay_nguoi_dung(req: Request, cred: Bearer) -> AuthUser:
    u, chua_2fa = _doc_user(req, cred)
    if chua_2fa:
        u.role = None
        u.campus_ids = []
    return u


def can_vai_tro(*roles: str) -> Any:
    """Chỉ cho nhân sự có vai trò thuộc `roles` (ADMIN luôn được phép), bắt buộc đã 2FA."""

    def dep(req: Request, cred: Bearer) -> AuthUser:
        u, chua_2fa = _doc_user(req, cred)
        if chua_2fa:
            raise AppError(401, "MFA_REQUIRED", "Tài khoản nhân sự cần xác thực hai lớp trước khi thao tác")
        if not u.role:
            raise khong_co_quyen()
        if u.role != "ADMIN" and roles and u.role not in roles:
            raise khong_co_quyen()
        return u

    return Depends(dep)


def dich_vu(x_service_token: Annotated[str | None, Header(alias="X-Service-Token")] = None) -> None:
    """Endpoint nội bộ chỉ cho BE 1 gọi bằng header X-Service-Token."""
    if not _kiem_tra_token_dich_vu(x_service_token):
        raise AppError(401, "UNAUTHORIZED", "Sai hoặc thiếu token dịch vụ (X-Service-Token)")


def dich_vu_hoac_vai_tro(*roles: str) -> Any:
    """Cho phép BE 1 (X-Service-Token) HOẶC nhân sự đã qua 2FA thuộc `roles`."""

    def dep(
        req: Request,
        cred: Bearer,
        x_service_token: Annotated[str | None, Header(alias="X-Service-Token")] = None,
    ) -> CallerContext:
        if x_service_token is not None:
            if not _kiem_tra_token_dich_vu(x_service_token):
                raise AppError(401, "UNAUTHORIZED", "Sai token dịch vụ (X-Service-Token)")
            return CallerContext(user=None, is_internal_service=True)
        u, chua_2fa = _doc_user(req, cred)
        if chua_2fa:
            raise AppError(401, "MFA_REQUIRED", "Tài khoản nhân sự cần xác thực hai lớp trước khi thao tác")
        if not u.role:
            raise khong_co_quyen()
        if u.role != "ADMIN" and roles and u.role not in roles:
            raise khong_co_quyen()
        return CallerContext(user=u, is_internal_service=False)

    return Depends(dep)


NguoiDung = Annotated[AuthUser, Depends(lay_nguoi_dung)]
IpClient = Annotated[str, Depends(ip_client)]
