"""SQ-01: Đăng nhập Google và cấp phiên."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from app.core.bao_mat import giai_token, ky_token
from app.core.config import settings
from app.core.loi import AppError
from app.core.thoi_gian import bay_gio
from app.dinh_danh.data.models import AppUser
from app.dinh_danh.data.nguoi_dung_repo import repo
from app.dinh_danh.domain.google import DanhBaGoogle, DanhBaGoogleThat, DanhBaRong, XacMinhGoogle, XacMinhGoogleThat

MOT_NGAY = timedelta(days=1)


def _google() -> XacMinhGoogle:
    return XacMinhGoogleThat(settings.GOOGLE_CLIENT_IDS, settings.GOOGLE_ALLOWED_DOMAIN)


def _danh_ba() -> DanhBaGoogle:
    if settings.GOOGLE_DIRECTORY_SA_JSON and settings.GOOGLE_DIRECTORY_ADMIN_EMAIL:
        return DanhBaGoogleThat(settings.GOOGLE_DIRECTORY_SA_JSON, settings.GOOGLE_DIRECTORY_ADMIN_EMAIL)
    return DanhBaRong()


class XacThucService:
    def __init__(self, google: XacMinhGoogle | None = None, danh_ba: DanhBaGoogle | None = None) -> None:
        self.google = google
        self.danh_ba = danh_ba

    def dang_nhap_google(self, id_token: str) -> dict[str, Any]:
        g = (self.google or _google()).xac_minh(id_token)
        user = repo.theo_google_sub(g.sub) or repo.theo_email(g.email)
        if not user:
            user = repo.tao(email=g.email, full_name=g.name, google_subject=g.sub)
        elif not user.google_subject:
            user = repo.cap_nhat(user.id, google_subject=g.sub)
        assert user
        # Lần đầu hoặc dữ liệu cũ hơn 24 giờ thì đồng bộ hồ sơ từ Google Directory
        if not user.last_synced_at or bay_gio() - user.last_synced_at > MOT_NGAY:
            user = self._dong_bo_ho_so(user)
        return self.cap_phien(user)

    def dang_nhap_dev(self, email: str, full_name: str | None = None) -> dict[str, Any]:
        """Chỉ dùng khi AUTH_DEV_LOGIN=true để team FE thử mà không cần Google."""
        if not settings.AUTH_DEV_LOGIN:
            raise AppError(404, "NOT_FOUND", "Không có endpoint này")
        user = repo.theo_email(email) or repo.tao(email=email, full_name=full_name or email)
        return self.cap_phien(user)

    def lam_moi(self, refresh_token: str) -> dict[str, Any]:
        try:
            p = giai_token(refresh_token)
        except AppError:
            raise AppError(401, "TOKEN_INVALID", "Refresh token không hợp lệ")
        if p.get("typ") != "refresh":
            raise AppError(401, "TOKEN_INVALID", "Sai loại token")
        user = repo.theo_id(p["sub"])
        if not user or user.status == "ANONYMIZED":
            raise AppError(401, "TOKEN_INVALID", "Tài khoản không tồn tại")
        # Giữ trạng thái 2FA của phiên (refresh nhân sự hạn ngắn STAFF_REFRESH_TOKEN_TTL_HOURS)
        return self.cap_phien(user, bool(p.get("mfa")))

    def phien_sau_2fa(self, user_id: str) -> dict[str, Any]:
        user = repo.theo_id(user_id)
        if not user:
            raise AppError(401, "TOKEN_INVALID", "Tài khoản không tồn tại")
        return self.cap_phien(user, True)

    def _dong_bo_ho_so(self, user: AppUser) -> AppUser:
        hs = (self.danh_ba or _danh_ba()).lay_ho_so(user.email)
        f: dict[str, Any] = {"last_synced_at": bay_gio()}
        if hs:
            if hs.full_name:
                f["full_name"] = hs.full_name
            if hs.group:
                f["user_group"] = hs.group
            if hs.student_code:
                f["student_code"] = hs.student_code
            # Bị khóa hoặc tốt nghiệp thì quyền mượn và in khóa theo (BRD 4.1)
            f["status"] = "LOCKED" if hs.locked else "GRADUATED" if hs.graduated else "ACTIVE"
            if f["status"] != "ACTIVE" and user.status == "ACTIVE":
                f["inactive_since"] = bay_gio()
            if f["status"] == "ACTIVE":
                f["inactive_since"] = None
        u = repo.cap_nhat(user.id, **f)
        assert u
        return u

    def cap_phien(self, user: AppUser, mfa: bool = False) -> dict[str, Any]:
        if user.status == "ANONYMIZED":
            raise AppError(403, "ACCOUNT_ANONYMIZED", "Tài khoản đã được xóa dữ liệu theo yêu cầu")
        staff = repo.nhan_su(user.id)
        base: dict[str, Any] = {"sub": str(user.id), "grp": user.user_group}
        if staff:
            base |= {"role": staff["role"], "cps": staff["campus_ids"], "nets": staff["allowed_networks"], "mfa": mfa}
        access = ky_token({**base, "typ": "access"}, timedelta(minutes=settings.ACCESS_TOKEN_TTL_MINUTES))
        refresh_ttl = (
            timedelta(hours=settings.STAFF_REFRESH_TOKEN_TTL_HOURS)
            if staff
            else timedelta(days=settings.REFRESH_TOKEN_TTL_DAYS)
        )
        refresh = ky_token(
            {"sub": str(user.id), "grp": user.user_group, **({"mfa": mfa} if staff else {}), "typ": "refresh"},
            refresh_ttl,
        )
        consent = repo.da_dong_y(user.id, settings.CONSENT_VERSION)
        active = user.status == "ACTIVE" and consent
        return {
            "access_token": access,
            "refresh_token": refresh,
            "expires_in": settings.ACCESS_TOKEN_TTL_MINUTES * 60,
            "user": user.model_dump(),
            "role": staff["role"] if staff else None,
            "can_borrow": active,
            "can_print": active,
            "consent_required": not consent,
            "consent_version": settings.CONSENT_VERSION,
            # Nhân sự: cần nhập mã 2FA (POST /auth/mfa/verify) trước khi dùng quyền nhân sự
            "mfa_required": bool(staff) and settings.STAFF_MFA_REQUIRED and not mfa,
            "mfa_enrolled": repo.da_bat_2fa(user.id) if staff else None,
        }


xac_thuc = XacThucService()
