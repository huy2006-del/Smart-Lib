"""Xác thực hai lớp bắt buộc cho mọi nhân sự (BRD v1.1 mục 8): thủ thư, kế toán, quản trị, kỹ thuật.

Hai tầng: (1) Google Workspace bật 2-Step Verification cho đơn vị của nhân sự; (2) BE 1 tự kiểm TOTP
để không phụ thuộc cấu hình Workspace (ID token Google không cho biết đã qua 2FA hay chưa).
"""

from __future__ import annotations

import logging
from typing import Any

from cryptography.exceptions import InvalidTag

from app.core.audit import ghi_audit
from app.core.bao_mat import AuthUser
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_tim_thay
from app.dinh_danh.domain.totp import giai_ma, khoa_ma_hoa, kiem_tra_ma, ma_hoa, otpauth_url, tao_bi_mat


def _khoa() -> bytes:
    return khoa_ma_hoa(settings.MFA_ENC_KEY)


def _doc_bi_mat(enc: str) -> tuple[str, bool]:
    try:
        return giai_ma(_khoa(), enc), False
    except InvalidTag:
        if settings.MFA_LEGACY_KEY_FALLBACK:
            logging.getLogger(__name__).warning("Đang thử khóa 2FA cũ, tắt MFA_LEGACY_KEY_FALLBACK sau chuyển đổi")
            try:
                return giai_ma(khoa_ma_hoa(f"mfa:{settings.JWT_SECRET}"), enc), True
            except InvalidTag:
                pass
        raise AppError(401, "MFA_INVALID", "Không đọc được thiết lập 2FA")


def trang_thai(user_id: str) -> dict[str, bool]:
    r = db.one("SELECT enabled_at FROM staff_mfa WHERE user_id = :u", {"u": user_id})
    return {"enrolled": bool(r and r["enabled_at"])}


def thiet_lap(u: AuthUser) -> dict[str, Any]:
    """Tạo bí mật mới (chỉ khi chưa kích hoạt). Web quản trị hiện QR từ otpauth_url."""
    if not u.role:
        raise AppError(403, "FORBIDDEN", "Chỉ tài khoản nhân sự cần 2FA")
    cur = db.one("SELECT enabled_at FROM staff_mfa WHERE user_id = :u", {"u": u.id})
    if cur and cur["enabled_at"]:
        raise AppError(409, "MFA_ALREADY_ENROLLED", "Đã kích hoạt 2FA. Mất điện thoại thì nhờ quản trị đặt lại")
    # Nếu quản trị reset giữa bước đọc token và thiết lập, không cho phiên cũ đặt khóa mới.
    user = db.one(
        "SELECT email FROM app_user WHERE id=:u AND token_version=:v FOR UPDATE", {"u": u.id, "v": u.token_version}
    )
    if not user:
        raise AppError(401, "TOKEN_INVALID", "Phiên nhân sự đã bị thu hồi")
    secret = tao_bi_mat()
    if not db.exec(
        """INSERT INTO staff_mfa (user_id, secret_enc) VALUES (:u, :s)
           ON CONFLICT (user_id) DO UPDATE SET secret_enc = EXCLUDED.secret_enc, last_step = 0, created_at = now() WHERE staff_mfa.enabled_at IS NULL""",
        {"u": u.id, "s": ma_hoa(_khoa(), secret)},
    ):
        raise AppError(409, "MFA_ALREADY_ENROLLED", "Đã kích hoạt 2FA")
    ghi_audit(actorId=u.id, action="MFA_SETUP", targetType="USER", targetId=u.id)
    return {"secret": secret, "otpauth_url": otpauth_url(settings.MFA_ISSUER, user["email"], secret)}


def xac_minh(user_id: str, code: str) -> bool:
    """Kiểm mã 6 số. Lần đầu đúng thì kích hoạt."""
    with db.atomic() as c:
        r = db.one(
            """SELECT secret_enc, enabled_at, last_step, failed_attempts, locked_until,
                locked_until > now() AS locked FROM staff_mfa WHERE user_id = :u FOR UPDATE""",
            {"u": user_id},
            c,
        )
        if not r:
            raise AppError(409, "MFA_NOT_ENROLLED", "Chưa thiết lập 2FA, gọi /auth/mfa/setup trước")
        if r["locked"]:
            return False
        secret, legacy = _doc_bi_mat(r["secret_enc"])
        step = kiem_tra_ma(secret, code, int(r["last_step"]))
        if step is None:
            count = 1 if r["locked_until"] else r["failed_attempts"] + 1
            db.exec(
                """UPDATE staff_mfa SET failed_attempts=:n,
                locked_until=CASE WHEN :n >= :limit THEN now()+make_interval(mins=>:mins) END
                WHERE user_id=:u""",
                {"n": count, "limit": settings.MFA_MAX_ATTEMPTS, "mins": settings.MFA_LOCK_MINUTES, "u": user_id},
                c,
            )
            ok = False
        else:
            db.exec(
                "UPDATE staff_mfa SET secret_enc=:enc, failed_attempts=0, locked_until=NULL, last_step = :s, enabled_at = COALESCE(enabled_at, now()) WHERE user_id = :u",
                {"u": user_id, "s": step, "enc": ma_hoa(_khoa(), secret) if legacy else r["secret_enc"]},
                c,
            )
            ok = True
        ghi_audit(actorId=user_id, action="MFA_VERIFIED" if ok else "MFA_FAILED", targetType="USER", targetId=user_id)
    return ok


def dat_lai(admin: AuthUser, user_id: str, ip: str | None = None) -> dict[str, bool]:
    """Quản trị đặt lại 2FA khi nhân sự mất điện thoại."""
    with db.atomic() as c:
        db.exec("UPDATE app_user SET token_version=token_version+1 WHERE id=:u", {"u": user_id}, c)
        if not db.exec("DELETE FROM staff_mfa WHERE user_id = :u", {"u": user_id}, c):
            raise khong_tim_thay("thiết lập 2FA")
        ghi_audit(actorId=admin.id, action="MFA_RESET", targetType="USER", targetId=user_id, ip=ip)
    return {"reset": True}
