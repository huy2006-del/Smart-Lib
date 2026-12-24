"""SQ-01: Đăng nhập Google và cấp phiên."""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from app.core.audit import ghi_audit
from app.core.bao_mat import AuthUser, giai_token, kiem_phien_nhan_su, ky_token, nhan_su_hien_tai
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError
from app.core.thoi_gian import bay_gio
from app.dinh_danh.data.models import AppUser
from app.dinh_danh.data.nguoi_dung_repo import repo
from app.dinh_danh.domain.google import DanhBaGoogle, DanhBaGoogleThat, DanhBaRong, XacMinhGoogle, XacMinhGoogleThat

log = logging.getLogger(__name__)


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
        # Lần đầu hoặc dữ liệu cũ hơn ngưỡng thì đồng bộ hồ sơ từ Google Directory
        if not user.last_synced_at or bay_gio() - user.last_synced_at > timedelta(
            hours=settings.GOOGLE_SYNC_STALE_HOURS
        ):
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
        if p.get("ver") is not None and user.token_version != p.get("ver"):
            raise AppError(401, "TOKEN_INVALID", "Phiên đăng nhập đã bị thu hồi")
        return self.cap_phien(user, bool(p.get("mfa")), previous=p)

    def phien_sau_2fa(self, u: AuthUser) -> dict[str, Any]:
        user = repo.theo_id(u.id)
        if not user or u.token_version is None:
            raise AppError(401, "TOKEN_INVALID", "Tài khoản không tồn tại")
        # Nhập lại từ phiên đã qua 2FA không gia hạn thời điểm gốc.
        return self.cap_phien(
            user,
            True,
            previous={"ver": u.token_version, "staff_since": u.staff_since if u.mfa else int(bay_gio().timestamp())},
        )

    def _dong_bo_ho_so(self, user: AppUser) -> AppUser:
        hs = (self.danh_ba or _danh_ba()).lay_ho_so(user.email)
        if hs is None:
            return user
        f: dict[str, Any] = {"last_synced_at": bay_gio()}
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
        u = repo.cap_nhat(user.id, dong_bo=True, **f)
        assert u
        return u

    def cap_phien(self, user: AppUser, mfa: bool = False, *, previous: dict[str, Any] | None = None) -> dict[str, Any]:
        if user.status == "ANONYMIZED":
            raise AppError(403, "ACCOUNT_ANONYMIZED", "Tài khoản đã được xóa dữ liệu theo yêu cầu")
        staff = nhan_su_hien_tai(str(user.id))
        base: dict[str, Any] = {"sub": str(user.id), "grp": user.user_group, "ver": user.token_version}
        access_ttl = settings.ACCESS_TOKEN_TTL_MINUTES * 60
        refresh_ttl = settings.REFRESH_TOKEN_TTL_DAYS * 86400
        if staff or (previous and ("mfa" in previous or "role" in previous or "staff_since" in previous)):
            now = int(bay_gio().timestamp())
            since = kiem_phien_nhan_su(previous, staff) if previous else now
            assert staff
            if staff["status"] != "ACTIVE":
                raise AppError(403, "ACCOUNT_INACTIVE", "Tài khoản không hoạt động")
            base.update(mfa=mfa, ver=staff["token_version"], staff_since=since)
            refresh_ttl = since + settings.STAFF_REFRESH_TOKEN_TTL * 3600 - now
            access_ttl = min(access_ttl, refresh_ttl)
        rights = {"role": staff["role"], "cps": staff["campus_ids"], "nets": staff["allowed_networks"]} if staff else {}
        access = ky_token({**base, **rights, "typ": "access"}, timedelta(seconds=access_ttl))
        refresh = ky_token({**base, "typ": "refresh"}, timedelta(seconds=refresh_ttl))
        if staff and previous is None:
            ghi_audit(actorId=str(user.id), action="STAFF_LOGIN", targetType="USER", targetId=str(user.id))
        consent = repo.da_dong_y(user.id, settings.CONSENT_VERSION)
        active = user.status == "ACTIVE" and consent
        return {
            "access_token": access,
            "refresh_token": refresh,
            "expires_in": access_ttl,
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


def job_05() -> None:
    """Đồng bộ Directory theo lô. Không đánh dấu thành công nếu không lấy được hồ sơ."""

    def chay() -> None:
        directory = xac_thuc.danh_ba or _danh_ba()
        if isinstance(directory, DanhBaRong):
            return
        service = XacThucService(danh_ba=directory)
        batch = db.many(
            """
            SELECT id FROM app_user WHERE google_subject IS NOT NULL AND status <> 'ANONYMIZED'
              AND (last_synced_at IS NULL OR last_synced_at < now() - make_interval(hours=>:hours))
            ORDER BY greatest(sync_attempted_at,last_synced_at) NULLS FIRST, id LIMIT :size
        """,
            {"hours": settings.GOOGLE_SYNC_STALE_HOURS, "size": settings.GOOGLE_SYNC_BATCH_SIZE},
        )
        for row in batch:
            try:
                user = repo.theo_id(row["id"])
                if not user or user.status == "ANONYMIZED":
                    continue
                # Một hồ sơ lỗi liên tục không được chiếm chỗ của lô sau.
                db.exec("UPDATE app_user SET sync_attempted_at=now() WHERE id=:id", {"id": row["id"]})
                if service._dong_bo_ho_so(user) is user:
                    log.warning("JOB-05 thiếu hồ sơ %s", row["id"])
            except Exception as exc:
                log.warning("JOB-05 lỗi tài khoản %s (%s)", row["id"], type(exc).__name__)

    db.with_job_lock("JOB-05", chay)
