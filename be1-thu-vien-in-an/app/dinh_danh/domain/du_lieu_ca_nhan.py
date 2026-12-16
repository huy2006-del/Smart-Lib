"""Quyền chủ thể dữ liệu và thời hạn lưu (BRD v1.1 mục 10.2; Luật BVDLCN 91/2025, NĐ 356/2025).

Dung hòa "sổ cái / audit chỉ ghi thêm" với quyền xóa:
- Không xóa dòng giao dịch mà ẩn danh hóa: cắt liên kết tới người (user_id = NULL) hoặc xóa thông tin định danh.
- Chứng từ kế toán giữ ở BE 2 đủ thời hạn luật kế toán; BE 1 không giữ số tiền gắn với tên người.
- Không xóa khi còn nghĩa vụ: sách đang mượn, phạt chưa trả, lệnh in đang chờ.
"""

from __future__ import annotations

import logging
from typing import Any

from app.chung.phu_thuoc import ctx
from app.core.bao_mat import AuthUser
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_tim_thay
from app.core.thoi_gian import bay_gio

log = logging.getLogger("du_lieu_ca_nhan")


def _retention() -> dict[str, int]:
    return {
        "loanHistoryMonths": settings.RETENTION_LOAN_HISTORY_MONTHS,
        "printJobMonths": settings.RETENTION_PRINT_JOB_MONTHS,
        "inactiveAccountMonths": settings.RETENTION_INACTIVE_ACCOUNT_MONTHS,
        "notificationDays": settings.RETENTION_NOTIFICATION_DAYS,
    }


def xuat(u: AuthUser) -> dict[str, Any]:
    """UC-22: xuất toàn bộ dữ liệu cá nhân BE 1 đang giữ (không gồm nội dung file in)."""
    p = {"u": u.id}

    def q(sql: str) -> list[dict[str, Any]]:
        return db.many(sql, p)

    data = {
        "generated_at": bay_gio(),
        "profile": db.one(
            "SELECT id, student_code, email, full_name, user_group, status, home_campus_id, created_at, last_synced_at "
            "FROM app_user WHERE id = :u",
            p,
        ),
        "cards": q("SELECT card_type, card_value, active, created_at FROM card_mapping WHERE user_id = :u"),
        "consents": q(
            "SELECT consent_version, accepted_at, withdrawn_at FROM consent_record WHERE user_id = :u ORDER BY accepted_at"
        ),
        "loans": q(
            """SELECT l.borrowed_at, l.due_date, l.returned_at, l.renew_count, l.channel, t.name AS title, c.barcode
               FROM loan l JOIN copy c ON c.id = l.copy_id JOIN title t ON t.id = c.title_id
               WHERE l.user_id = :u ORDER BY l.borrowed_at DESC"""
        ),
        "reservations": q(
            "SELECT r.status, r.created_at, t.name AS title FROM reservation r JOIN title t ON t.id = r.title_id WHERE r.user_id = :u"
        ),
        "fines": q(
            "SELECT fine_type, amount, status, created_at FROM fine WHERE user_id = :u ORDER BY created_at DESC"
        ),
        "print_jobs": q(
            "SELECT code, status, sheets_planned, sheets_printed, amount_captured, amount_refunded, created_at "
            "FROM print_job WHERE user_id = :u ORDER BY created_at DESC"
        ),
        "data_requests": q(
            "SELECT kind, status, created_at, processed_at FROM data_request WHERE user_id = :u ORDER BY created_at DESC"
        ),
        "retention": _retention(),
    }
    db.exec("INSERT INTO data_request (user_id, kind, status, processed_at) VALUES (:u, 'EXPORT', 'DONE', now())", p)
    return data


def rut_dong_y(u: AuthUser) -> dict[str, Any]:
    """UC-23: không mượn, không in được nữa cho tới khi đồng ý lại. Dữ liệu cũ xử lý theo thời hạn lưu."""
    n = db.exec(
        "UPDATE consent_record SET withdrawn_at = now() WHERE user_id = :u AND consent_version = :v AND withdrawn_at IS NULL",
        {"u": u.id, "v": settings.CONSENT_VERSION},
    )
    if not n:
        raise AppError(409, "NO_ACTIVE_CONSENT", "Bạn chưa đồng ý hoặc đã rút đồng ý trước đó")
    db.exec(
        "INSERT INTO data_request (user_id, kind, status, processed_at) VALUES (:u, 'WITHDRAW_CONSENT', 'DONE', now())",
        {"u": u.id},
    )
    return {"withdrawn": True, "can_borrow": False, "can_print": False}


def tao_yeu_cau(u: AuthUser, kind: str, reason: str | None) -> dict[str, Any] | None:
    if db.one(
        "SELECT id FROM data_request WHERE user_id = :u AND kind = :k AND status = 'PENDING'", {"u": u.id, "k": kind}
    ):
        raise AppError(409, "REQUEST_PENDING", "Bạn đã có yêu cầu đang chờ xử lý")
    return db.one(
        "INSERT INTO data_request (user_id, kind, reason) VALUES (:u, :k, :r) RETURNING *",
        {"u": u.id, "k": kind, "r": reason},
    )


def cua_toi(u: AuthUser) -> list[dict[str, Any]]:
    return db.many(
        "SELECT id, kind, status, reason, note, created_at, processed_at FROM data_request WHERE user_id = :u ORDER BY created_at DESC",
        {"u": u.id},
    )


def ds_cho_xu_ly() -> list[dict[str, Any]]:
    return db.many(
        """SELECT r.*, u.student_code, u.full_name FROM data_request r JOIN app_user u ON u.id = r.user_id
           WHERE r.status = 'PENDING' ORDER BY r.created_at"""
    )


def nghia_vu(user_id: Any) -> dict[str, int]:
    """Nghĩa vụ còn mở khiến chưa xóa được."""
    r = db.one(
        """SELECT (SELECT count(*) FROM loan WHERE user_id = :u AND returned_at IS NULL) AS loans,
                  (SELECT count(*) FROM fine WHERE user_id = :u AND status = 'UNPAID') AS fines,
                  (SELECT count(*) FROM print_job WHERE user_id = :u
                     AND status IN ('AWAITING_PAYMENT','PENDING_HOLD','HELD','RELEASED','PRINTING')) AS jobs""",
        {"u": user_id},
    )
    assert r
    return r


def xu_ly(admin: AuthUser, id: str, approve: bool, note: str | None, ip: str | None) -> dict[str, Any] | None:
    """UC-49: chỉ quản trị xử lý. Duyệt xóa chỉ khi không còn nghĩa vụ."""
    r = db.one("SELECT * FROM data_request WHERE id = :id", {"id": id})
    if not r:
        raise khong_tim_thay("yêu cầu")
    if r["status"] != "PENDING":
        raise AppError(409, "REQUEST_CLOSED", "Yêu cầu đã xử lý")
    if approve and r["kind"] == "DELETE":
        nv = nghia_vu(r["user_id"])
        if nv["loans"] or nv["fines"] or nv["jobs"]:
            raise AppError(
                409, "HAS_OBLIGATIONS", "Bạn đọc còn sách đang mượn, phạt chưa trả hoặc lệnh in đang chờ", nv
            )
        an_danh(r["user_id"])
    out = db.one(
        "UPDATE data_request SET status = :s, note = :n, processed_by = :a, processed_at = now() WHERE id = :id RETURNING *",
        {"id": id, "s": "DONE" if approve else "REJECTED", "n": note, "a": admin.id},
    )
    ctx.be2.ghi_audit(
        actorId=admin.id,
        action="DATA_REQUEST_APPROVE" if approve else "DATA_REQUEST_REJECT",
        targetType="DATA_REQUEST",
        targetId=str(id),
        ip=ip,
    )
    return out


def an_danh(user_id: Any) -> None:
    """Ẩn danh hóa: xóa thông tin định danh, giữ dòng giao dịch cho thống kê."""
    p = {"u": user_id}
    with db.tx() as c:
        for sql in (
            "DELETE FROM card_mapping WHERE user_id = :u",
            "DELETE FROM qr_token WHERE user_id = :u",
            "DELETE FROM notification_log WHERE user_id = :u",
            "DELETE FROM staff_mfa WHERE user_id = :u",
            "UPDATE reservation SET status = 'CANCELLED' WHERE user_id = :u AND status IN ('WAITING','READY')",
            "UPDATE loan SET user_group = COALESCE(user_group, (SELECT user_group FROM app_user WHERE id = :u)) WHERE user_id = :u",
            """UPDATE app_user SET email = 'an-danh+' || id || '@an-danh.invalid', full_name = 'Đã ẩn danh', student_code = NULL,
                 google_subject = NULL, status = 'ANONYMIZED', anonymized_at = now() WHERE id = :u""",
        ):
            db.exec(sql, p, c)


def chay_dinh_ky() -> None:
    """Hằng đêm 02:30 giờ VN."""
    if settings.SCHEDULER_ENABLED:
        db.with_job_lock("thoi-han-luu", ap_thoi_han_luu)


def ap_thoi_han_luu() -> dict[str, int]:
    """Áp thời hạn lưu:
    - Lịch sử mượn đã trả quá hạn: cắt liên kết người mượn, giữ nhóm để thống kê.
    - Lệnh in kết thúc quá hạn: cắt liên kết người in (file đã xóa ngay sau khi in).
    - Nhật ký thông báo, QR, Idempotency-Key cũ: xóa.
    - Tài khoản tốt nghiệp / bị khóa quá hạn và không còn nghĩa vụ: ẩn danh hóa.
    """
    m = {"m": settings.RETENTION_LOAN_HISTORY_MONTHS}
    pj = {"m": settings.RETENTION_PRINT_JOB_MONTHS}
    loans = db.exec(
        """UPDATE loan l SET user_group = COALESCE(l.user_group, u.user_group), user_id = NULL FROM app_user u
           WHERE u.id = l.user_id AND l.returned_at IS NOT NULL AND l.returned_at < now() - make_interval(months => :m)
             AND NOT EXISTS (SELECT 1 FROM fine f WHERE f.loan_id = l.id AND f.status = 'UNPAID')""",
        m,
    )
    jobs = db.exec(
        """UPDATE print_job SET user_id = NULL WHERE user_id IS NOT NULL
             AND finished_at < now() - make_interval(months => :m) AND settlement <> 'PENDING'""",
        pj,
    )
    db.exec(
        "UPDATE print_quote SET user_id = NULL WHERE user_id IS NOT NULL AND created_at < now() - make_interval(months => :m)",
        pj,
    )
    db.exec(
        "UPDATE print_file SET owner_id = NULL WHERE owner_id IS NOT NULL AND deleted_at < now() - make_interval(months => :m)",
        pj,
    )
    db.exec(
        "UPDATE incident_print SET user_id = NULL WHERE user_id IS NOT NULL AND occurred_at < now() - make_interval(months => :m)",
        pj,
    )
    notis = db.exec(
        "DELETE FROM notification_log WHERE sent_at < now() - make_interval(days => :d)",
        {"d": settings.RETENTION_NOTIFICATION_DAYS},
    )
    db.exec("DELETE FROM qr_token WHERE expires_at < now() - interval '1 day'")
    db.exec("DELETE FROM idempotency_record WHERE created_at < now() - interval '7 days'")

    het_han = db.many(
        "SELECT id FROM app_user WHERE status IN ('GRADUATED','LOCKED') AND inactive_since < now() - make_interval(months => :m)",
        {"m": settings.RETENTION_INACTIVE_ACCOUNT_MONTHS},
    )
    accounts = 0
    for u in het_han:
        nv = nghia_vu(u["id"])
        if nv["loans"] or nv["fines"] or nv["jobs"]:
            continue
        an_danh(u["id"])
        accounts += 1
    kq = {
        "loans_detached": loans,
        "print_jobs_detached": jobs,
        "notifications_deleted": notis,
        "accounts_anonymized": accounts,
    }
    if loans or jobs or accounts:
        log.info("Áp thời hạn lưu: %s", kq)
    return kq
