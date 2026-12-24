"""Hồ sơ, quyền mượn/in, QR động, thẻ, nhân sự, cơ sở (UC-02, 03, 32, 38, 47)."""

from __future__ import annotations

import json
import secrets
from datetime import timedelta
from typing import Any

from app.core.audit import ghi_audit
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_tim_thay, xung_dot
from app.core.mang import kiem_tra_danh_sach_cidr, tim_co_so_theo_ip
from app.core.thoi_gian import bay_gio
from app.dinh_danh.data.nguoi_dung_repo import repo

# Tiền tố nội dung QR động. Quầy / agent nhận chuỗi này và gửi về BE 1.
QR_PREFIX = "SLQR1."


def ho_so(user_id: str, role: str | None, campus_ids: list[str]) -> dict[str, Any]:
    """UC-02: hồ sơ, quyền và trạng thái đồng ý dữ liệu."""
    user = repo.theo_id(user_id)
    if not user:
        raise khong_tim_thay("tài khoản")
    consent = repo.da_dong_y(user_id, settings.CONSENT_VERSION)
    cards = db.many(
        "SELECT id, card_type, card_value, active FROM card_mapping WHERE user_id = :u ORDER BY created_at",
        {"u": user_id},
    )
    return {
        "user": user.model_dump(),
        "role": role,
        "campus_ids": campus_ids,
        **_quyen(user_id, consent),
        "consent_required": not consent,
        "consent_version": settings.CONSENT_VERSION,
        "cards": cards,
    }


def quyen(user_id: Any) -> dict[str, Any]:
    """Quyền mượn/in tính ở BE (BRD 11). Không mượn mới khi còn sách quá hạn
    (và khi còn phạt chưa trả nếu bật BLOCK_BORROW_ON_UNPAID_FINES)."""
    return _quyen(user_id, repo.da_dong_y(user_id, settings.CONSENT_VERSION))


def _quyen(user_id: Any, consent: bool) -> dict[str, Any]:
    r = db.one(
        """SELECT u.status,
             (SELECT count(*) FROM loan l WHERE l.user_id = u.id AND l.returned_at IS NULL
                AND l.due_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS overdue,
             (SELECT count(*) FROM fine f WHERE f.user_id = u.id AND f.status = 'UNPAID') AS unpaid
           FROM app_user u WHERE u.id = :u""",
        {"u": user_id},
    )
    if not r:
        raise khong_tim_thay("tài khoản")
    active = r["status"] == "ACTIVE"
    reasons: list[str] = []
    if not active:
        reasons.append(f"ACCOUNT_{r['status']}")
    # Chưa đồng ý hoặc đã rút đồng ý xử lý dữ liệu thì không mượn, không in (chỉ xem)
    if not consent:
        reasons.append("CONSENT_REQUIRED")
    if r["overdue"] > 0:
        reasons.append("HAS_OVERDUE")
    if settings.BLOCK_BORROW_ON_UNPAID_FINES and r["unpaid"] > 0:
        reasons.append("HAS_UNPAID_FINES")
    return {"can_borrow": not reasons, "can_print": active and consent, "borrow_block_reasons": reasons}


def dong_y(user_id: str, version: str) -> dict[str, Any]:
    if version != settings.CONSENT_VERSION:
        raise AppError(422, "CONSENT_VERSION_MISMATCH", f"Phiên bản hiện hành là {settings.CONSENT_VERSION}")
    changed = db.exec(
        """INSERT INTO consent_record (user_id, consent_version) VALUES (:u, :v)
           ON CONFLICT (user_id, consent_version) DO UPDATE SET accepted_at = now(), withdrawn_at = NULL
           WHERE consent_record.withdrawn_at IS NOT NULL""",
        {"u": user_id, "v": version},
    )
    if changed:
        ghi_audit(
            actorId=user_id,
            action="CONSENT_ACCEPT",
            targetType="USER",
            targetId=user_id,
            after={"consent_version": version},
        )
    return {"consent_version": version, "accepted": True}


def khoa_thu_cong(user_id: str, khoa: bool) -> dict[str, Any] | None:
    """Khóa/mở khóa thủ công (vi phạm nội quy). Đồng bộ Google lần sau không tự mở lại tài khoản bị khóa tay."""
    u = repo.theo_id(user_id)
    if not u or u.status == "ANONYMIZED":
        raise khong_tim_thay("bạn đọc")
    if khoa and u.status != "ACTIVE":
        raise AppError(409, "ACCOUNT_NOT_ACTIVE", "Tài khoản không ở trạng thái hoạt động")
    if not khoa and u.status != "LOCKED":
        raise AppError(409, "ACCOUNT_NOT_LOCKED", "Tài khoản không bị khóa")
    changed = db.one(
        """UPDATE app_user SET status = CAST(:s AS varchar), manually_locked=:lock,
             inactive_since = CASE WHEN CAST(:s AS varchar) = 'LOCKED' THEN now() ELSE NULL END, last_synced_at = now()
           WHERE id = :u AND status=:old RETURNING id, student_code, full_name, status""",
        {"u": user_id, "old": u.status, "lock": khoa, "s": "LOCKED" if khoa else "ACTIVE"},
    )
    if not changed:
        raise xung_dot("ACCOUNT_NOT_ACTIVE" if khoa else "ACCOUNT_NOT_LOCKED", "Trạng thái tài khoản đã thay đổi")
    return changed


def tao_qr(user_id: str) -> dict[str, Any]:
    """UC-03: QR động thay thẻ, hết hạn sau vài chục giây, dùng một lần."""
    user = repo.theo_id(user_id)
    if not user or user.status != "ACTIVE":
        raise AppError(403, "ACCOUNT_INACTIVE", "Tài khoản không hoạt động")
    nonce = secrets.token_urlsafe(24)
    expires = bay_gio() + timedelta(seconds=settings.QR_TOKEN_TTL_SECONDS)
    db.exec(
        "INSERT INTO qr_token (nonce, user_id, expires_at) VALUES (:n, :u, :e)",
        {"n": nonce, "u": user_id, "e": expires},
    )
    db.exec("DELETE FROM qr_token WHERE user_id = :u AND expires_at < now() - interval '1 hour'", {"u": user_id})
    return {"qr_payload": QR_PREFIX + nonce, "expires_at": expires, "ttl_seconds": settings.QR_TOKEN_TTL_SECONDS}


def dung_qr(payload: str) -> str | None:
    """Đổi QR thành người dùng, một lần duy nhất (chống dùng lại QR đã chụp, BRD 10.3)."""
    nonce = payload.removeprefix(QR_PREFIX)
    r = db.one(
        "UPDATE qr_token SET used_at = now() WHERE nonce = :n AND used_at IS NULL AND expires_at > now() RETURNING user_id",
        {"n": nonce},
    )
    return str(r["user_id"]) if r else None


# ===== Thẻ (ánh xạ số SV ↔ thẻ từ / NFC / mã vạch, BRD 4.1) =====


def them_the(user_id: str, card_type: str, card_value: str) -> dict[str, Any] | None:
    if not repo.theo_id(user_id):
        raise khong_tim_thay("bạn đọc")
    if db.one("SELECT user_id FROM card_mapping WHERE card_value = :v", {"v": card_value}):
        raise xung_dot("CARD_IN_USE", "Mã thẻ đã gắn với tài khoản khác")
    return db.one(
        "INSERT INTO card_mapping (user_id, card_type, card_value) VALUES (:u, :t, :v) RETURNING *",
        {"u": user_id, "t": card_type, "v": card_value},
    )


def khoa_the(card_id: str) -> dict[str, Any]:
    r = db.one("UPDATE card_mapping SET active = false WHERE id = :id RETURNING *", {"id": card_id})
    if not r:
        raise khong_tim_thay("thẻ")
    return r


def tim_ban_doc(q: str, limit: int = 20) -> list[dict[str, Any]]:
    """UC-32: tra cứu bạn đọc theo tên, email, mã số SV hoặc mã thẻ."""
    return db.many(
        """SELECT u.id, u.student_code, u.email, u.full_name, u.user_group, u.status, u.home_campus_id,
             (SELECT count(*) FROM loan l WHERE l.user_id = u.id AND l.returned_at IS NULL) AS open_loans,
             (SELECT coalesce(sum(amount),0) FROM fine f WHERE f.user_id = u.id AND f.status = 'UNPAID') AS unpaid_fines
           FROM app_user u
           WHERE u.student_code = :q OR u.email ILIKE :like OR u.full_name ILIKE :like
              OR u.id IN (SELECT user_id FROM card_mapping WHERE card_value = :q)
           ORDER BY u.full_name LIMIT :lim""",
        {"q": q, "like": f"%{q}%", "lim": limit},
    )


# ===== Nhân sự (UC-47) =====


def ds_nhan_su() -> list[dict[str, Any]]:
    return db.many(
        """SELECT s.user_id, u.email, u.full_name, s.role, s.mfa_required, s.allowed_networks,
             EXISTS (SELECT 1 FROM staff_mfa m WHERE m.user_id = s.user_id AND m.enabled_at IS NOT NULL) AS mfa_enrolled,
             COALESCE(array_agg(sc.campus_id) FILTER (WHERE sc.campus_id IS NOT NULL), '{}') AS campus_ids
           FROM staff_account s JOIN app_user u ON u.id = s.user_id
           LEFT JOIN staff_campus_scope sc ON sc.user_id = s.user_id
           GROUP BY s.user_id, u.email, u.full_name ORDER BY u.full_name"""
    )


def dat_nhan_su(user_id: str, role: str, campus_ids: list[str], allowed_networks: list[str] | None) -> dict[str, Any]:
    if not repo.theo_id(user_id):
        raise khong_tim_thay("tài khoản")
    if role == "LIBRARIAN" and not campus_ids:
        raise AppError(422, "CAMPUS_SCOPE_REQUIRED", "Thủ thư phải gắn ít nhất một cơ sở")
    before = repo.nhan_su(user_id)
    nets = allowed_networks or []
    with db.tx() as c:
        # Thứ tự khóa giống thu hồi nhân sự / đặt lại 2FA.
        db.exec("UPDATE app_user SET token_version=token_version+1 WHERE id=:u", {"u": user_id}, c)
        # v1.1: mọi nhân sự bắt buộc 2FA (BRD 8 sửa đổi)
        db.exec(
            """INSERT INTO staff_account (user_id, role, mfa_required, allowed_networks) VALUES (:u, :r, true, CAST(:n AS jsonb))
               ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, mfa_required = EXCLUDED.mfa_required,
                 allowed_networks = EXCLUDED.allowed_networks""",
            {"u": user_id, "r": role, "n": json.dumps(nets)},
            c,
        )
        db.exec("DELETE FROM staff_campus_scope WHERE user_id = :u", {"u": user_id}, c)
        for cid in campus_ids:
            db.exec("INSERT INTO staff_campus_scope (user_id, campus_id) VALUES (:u, :c)", {"u": user_id, "c": cid}, c)
    after = {"user_id": user_id, "role": role, "mfa_required": True, "campus_ids": campus_ids, "allowed_networks": nets}
    return {"before": before, "after": after}


def xoa_nhan_su(user_id: str) -> None:
    with db.tx() as c:
        db.exec("UPDATE app_user SET token_version=token_version+1 WHERE id=:u", {"u": user_id}, c)
        db.exec("DELETE FROM staff_campus_scope WHERE user_id = :u", {"u": user_id}, c)
        db.exec("DELETE FROM staff_account WHERE user_id = :u", {"u": user_id}, c)


# ===== Cơ sở =====


def ds_co_so() -> list[dict[str, Any]]:
    return db.many("SELECT * FROM campus ORDER BY code")


def co_so_theo_mang(ip: str) -> dict[str, Any]:
    """App gọi khi mở màn tự mượn hoặc in: tự điền cơ sở theo Wi-Fi thư viện đang kết nối."""
    cs = tim_co_so_theo_ip(db, ip)
    return {"in_library_network": cs is not None, "campus": cs}


def dat_mang_co_so(campus_id: str, cidrs: list[str]) -> dict[str, Any]:
    """Quản trị đặt dải IP Wi-Fi riêng cho một cơ sở; không được trùng dải của cơ sở khác."""
    ds = list(dict.fromkeys(c.strip() for c in cidrs if c.strip()))
    khac = db.many("SELECT code, self_service_networks FROM campus WHERE id <> :id", {"id": campus_id})
    kiem_tra_danh_sach_cidr(ds, [{"code": k["code"], "nets": k["self_service_networks"] or []} for k in khac])
    r = db.one(
        "UPDATE campus SET self_service_networks = CAST(:n AS jsonb) WHERE id = :id RETURNING *",
        {"id": campus_id, "n": json.dumps(ds)},
    )
    if not r:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy cơ sở")
    return r


def tao_co_so(code: str, name: str, is_pilot: bool) -> dict[str, Any] | None:
    return db.one(
        "INSERT INTO campus (code, name, is_pilot) VALUES (:c, :n, :p) RETURNING *",
        {"c": code, "n": name, "p": is_pilot},
    )


# ===== Thiết bị nhận thông báo đẩy (FCM / APNs) =====


def dang_ky_thiet_bi(user_id: str, platform: str, token: str) -> dict[str, Any]:
    r = db.one(
        """INSERT INTO device_token (user_id, platform, token, active, updated_at)
           VALUES (:u, :p, :t, true, now())
           ON CONFLICT (token) DO UPDATE
             SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, active = true, updated_at = now()
           RETURNING id, platform, token, active, updated_at""",
        {"u": user_id, "p": platform, "t": token},
    )
    assert r
    return r


def huy_thiet_bi(user_id: str, token: str) -> dict[str, bool]:
    db.exec(
        "UPDATE device_token SET active = false, updated_at = now() WHERE user_id = :u AND token = :t",
        {"u": user_id, "t": token},
    )
    return {"ok": True}
