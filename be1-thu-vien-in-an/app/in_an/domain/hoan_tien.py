"""SQ-07 Hoàn tiền in lỗi.

Luồng: thủ thư đề xuất trên web → BE 2 (hỗ trợ, phê duyệt) gọi BE 1 kiểm tra và ghi nhận → BE 1 trả số tiền và mã
thanh toán gốc → BE 2 chuyển tiền thật. BE 1 giữ quy tắc vì nắm dữ liệu lệnh và log máy in.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import Connection

from app.chung.phu_thuoc import ctx
from app.core.audit import ghi_audit
from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_co_quyen, khong_tim_thay
from app.core.thoi_gian import thang_vn
from app.in_an.domain import mien_phi
from app.in_an.domain.quy_tac_hoan_tien import THONG_DIEP_HOAN_TIEN, DuLieuHoanTien, kiem_tra_hoan_tien

log = logging.getLogger("hoan_tien")
SU_KIEN_LOI = ("JAM", "OUT_OF_TONER", "ERROR")


def _du_lieu(
    job_id: str, amount: int | None, requested_by: str, approved_by: str | None = None, c: Connection | None = None
) -> dict[str, Any]:
    j = db.one("SELECT * FROM print_job WHERE id = :id", {"id": job_id}, c)
    if not j:
        raise khong_tim_thay("lệnh in")
    events = db.many(
        "SELECT event_type, sheets, detail, occurred_at, printer_id FROM print_event WHERE job_id = :id "
        "ORDER BY occurred_at",
        {"id": job_id},
        c,
    )
    da_hoan = bool(db.one("SELECT 1 FROM print_refund WHERE job_id = :id", {"id": job_id}, c))
    co_log_loi = j["status"] == "PARTIAL" or any(e["event_type"] in SU_KIEN_LOI for e in events)
    thong_ke = {"n": 0, "total": 0}
    if j["user_id"]:
        thong_ke = (
            db.one(
                """SELECT count(*) AS n, coalesce(sum(amount), 0) AS total FROM print_refund
                             WHERE user_id = :u AND created_at > now() - interval '30 days'""",
                {"u": j["user_id"]},
                c,
            )
            or thong_ke
        )
    la_quan_tri = bool(approved_by) and bool(
        db.one("SELECT 1 FROM staff_account WHERE user_id = :u AND role = 'ADMIN'", {"u": approved_by}, c)
    )
    so_tien = amount if amount is not None else j["amount_captured"]
    kq = kiem_tra_hoan_tien(
        DuLieuHoanTien(
            job_status=j["status"],
            job_user_id=str(j["user_id"]) if j["user_id"] else None,
            amount_captured=j["amount_captured"],
            da_hoan=da_hoan,
            co_log_loi=co_log_loi,
            so_tien_de_nghi=so_tien,
            nguoi_de_nghi=requested_by,
            nguoi_duyet_la_quan_tri=la_quan_tri,
            so_lan_hoan_30_ngay=int(thong_ke["n"]),
            tong_hoan_30_ngay=int(thong_ke["total"]),
            han_muc_so_lan=settings.REFUND_MAX_COUNT_PER_READER_30D,
            han_muc_so_tien=settings.REFUND_MAX_AMOUNT_PER_READER_30D,
        )
    )
    return {"j": j, "events": events, "co_log_loi": co_log_loi, "so_tien": so_tien, "kq": kq, "thong_ke": thong_ke}


def kiem_tra(job_id: str, requested_by: str, amount: int | None = None) -> dict[str, Any]:
    """Xem trước: lệnh có hoàn được không, cần ai duyệt, kèm log lỗi để thủ thư đối chiếu."""
    d = _du_lieu(job_id, amount, requested_by)
    j = d["j"]
    return {
        "job_id": job_id,
        "max_amount": j["amount_captured"],
        "amount": d["so_tien"],
        "free_sheets": 0 if j["free_refunded"] else j["free_sheets_used"],
        "has_error_log": d["co_log_loi"],
        "events": d["events"],
        "reader_30d": {
            "count": int(d["thong_ke"]["n"]),
            "total": int(d["thong_ke"]["total"]),
            "limit_count": settings.REFUND_MAX_COUNT_PER_READER_30D,
            "limit_amount": settings.REFUND_MAX_AMOUNT_PER_READER_30D,
        },
        "allowed_for_librarian": not d["kq"]["reasons"],
        "requires_admin": d["kq"]["can_admin"],
        "reasons": d["kq"]["reasons"],
    }


def ghi_nhan(
    job_id: str,
    amount: int | None,
    reason: str,
    requested_by: str,
    approved_by: str | None = None,
    be1_chuyen_tien: bool = False,
) -> dict[str, Any]:
    """Ghi nhận hoàn tiền (một lần mỗi lệnh), hoàn luôn tờ miễn phí đã trừ.
    Trả mã thanh toán gốc để BE 2 hoàn đúng nguồn (PER_JOB) hoặc vào ví (WALLET)."""
    with db.atomic() as c:
        dong = db.one("SELECT user_id FROM print_job WHERE id = :id FOR UPDATE", {"id": job_id}, c)
        if dong and dong["user_id"]:
            # Khóa theo bạn đọc: hai lệnh của cùng một người không qua được bước kiểm hạn mức cùng lúc
            db.exec("SELECT pg_advisory_xact_lock(hashtext(:k))", {"k": f"refund:{dong['user_id']}"}, c)
        x = _du_lieu(job_id, amount, requested_by, approved_by, c)
        if not x["kq"]["ok"]:
            code = x["kq"]["reasons"][0]
            status = 409 if code == "REFUND_ALREADY_DONE" else 403 if code == "SELF_REFUND" else 422
            raise AppError(status, code, THONG_DIEP_HOAN_TIEN[code], {"reasons": x["kq"]["reasons"]})
        j = x["j"]
        free_sheets = 0
        if not j["free_refunded"] and j["free_sheets_used"] > 0 and j["user_id"]:
            # Hoàn vào tháng hiện tại nếu tháng của lệnh đã qua (tờ miễn phí không cộng dồn)
            thang = thang_vn()
            user = db.one("SELECT user_group FROM app_user WHERE id = :id", {"id": j["user_id"]}, c)
            assert user
            mien_phi.bo_dem(j["user_id"], user["user_group"], thang, c)
            p = {"u": j["user_id"], "m": thang, "n": j["free_sheets_used"]}
            if j["quota_month"] == thang:
                db.exec(
                    "UPDATE free_quota SET used = GREATEST(used - :n, 0) WHERE user_id = :u AND year_month = :m", p, c
                )
            else:
                db.exec("UPDATE free_quota SET granted = granted + :n WHERE user_id = :u AND year_month = :m", p, c)
            db.exec("UPDATE print_job SET free_refunded = true WHERE id = :id", {"id": j["id"]}, c)
            free_sheets = j["free_sheets_used"]
        # Ghi nhận từ web quản trị (be1_chuyen_tien): BE 1 nhờ BE 2 hoàn về nguồn thanh toán của lệnh (MoMo/VietQR).
        # Luồng BE 2 gọi /internal/.../refunds hoặc ví nội bộ: BE 2 tự chuyển tiền.
        if x["so_tien"] <= 0:
            transfer = "NONE"
        elif be1_chuyen_tien and j["payment_mode"] == "PER_JOB" and j["payment_ref"]:
            transfer = "PENDING"
        else:
            transfer = "BY_BE2"
        r = db.one(
            """INSERT INTO print_refund (job_id, user_id, amount, free_sheets, reason, has_error_log, requested_by,
                 approved_by, transfer_status)
               VALUES (:j, :u, :a, :f, :r, :log, :req, :appr, :ts) RETURNING *""",
            {
                "j": j["id"],
                "u": j["user_id"],
                "a": x["so_tien"],
                "f": free_sheets,
                "r": reason,
                "log": x["co_log_loi"],
                "req": requested_by,
                "appr": approved_by,
                "ts": transfer,
            },
            c,
        )
        assert r
        ghi_audit(actorId=requested_by, action="PRINT_REFUND_MANUAL", targetType="PRINT_JOB", targetId=str(j["id"]))
        return {
            "refund_id": r["id"],
            "job_id": j["id"],
            "amount": r["amount"],
            "free_sheets": free_sheets,
            "payment_mode": j["payment_mode"],
            "payment_ref": j["payment_ref"],
            "hold_ref": j["hold_ref"],
            "user_id": j["user_id"],
            "transfer_status": transfer,
        }


def ghi_nhan_tu_web(staff: AuthUser, job_id: str, amount: int | None, reason: str) -> dict[str, Any]:
    """Thủ thư / kế toán / quản trị ghi nhận hoàn tiền trên web quản trị.
    Quản trị tự duyệt luôn (vượt hạn mức hoặc không có log lỗi); thủ thư gặp trường hợp đó nhận 422 NEEDS_ADMIN_*.
    Sau khi ghi nhận, BE 1 nhờ BE 2 hoàn tiền về nguồn thanh toán; lỗi thì job gọi lại, không hoàn hai lần."""
    j = db.one("SELECT campus_id FROM print_job WHERE id = :id", {"id": job_id})
    if not j:
        raise khong_tim_thay("lệnh in")
    if not co_quyen_co_so(staff, j["campus_id"]):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    kq = ghi_nhan(job_id, amount, reason, staff.id, staff.id if staff.role == "ADMIN" else None, be1_chuyen_tien=True)
    if kq["transfer_status"] == "PENDING":
        kq["transfer_status"] = chuyen_tien(kq["refund_id"])
    return kq


def chuyen_tien(refund_id: Any) -> str:
    """Nhờ BE 2 hoàn tiền của một lần hoàn thủ công. Idempotent theo refund_id. Trả trạng thái mới."""
    r = db.one(
        """SELECT r.*, j.payment_ref FROM print_refund r JOIN print_job j ON j.id = r.job_id
           WHERE r.id = :id AND r.transfer_status = 'PENDING'""",
        {"id": refund_id},
    )
    if not r:
        return "DONE"
    try:
        ctx.be2.hoan_tien(
            paymentRef=r["payment_ref"],
            amount=r["amount"],
            reason="PRINT_ERROR_MANUAL",
            idempotencyKey=f"{r['id']}:manual-refund",
        )
    except Exception as e:  # noqa: BLE001
        db.exec("UPDATE print_refund SET transfer_attempts = transfer_attempts + 1 WHERE id = :id", {"id": r["id"]})
        log.warning("Hoàn tiền %s chưa chuyển được, sẽ thử lại: %s", r["id"], e)
        return "PENDING"
    db.exec("UPDATE print_refund SET transfer_status = 'DONE' WHERE id = :id", {"id": r["id"]})
    return "DONE"


def chuyen_tien_ton() -> None:
    """Job: gọi lại các lần hoàn chưa chuyển được (BE 2 sập lúc ghi nhận)."""
    for r in db.many(
        "SELECT id FROM print_refund WHERE transfer_status = 'PENDING' AND transfer_attempts < 50 ORDER BY created_at LIMIT 100"
    ):
        chuyen_tien(r["id"])


def ds(
    staff: AuthUser, campus_id: str | None = None, tu: str | None = None, den: str | None = None
) -> list[dict[str, Any]]:
    """Danh sách hoàn tiền cho kế toán / thủ thư đối chiếu (không có tên file)."""
    if campus_id and not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    rows = db.many(
        """SELECT r.id, r.job_id, j.code AS job_code, j.campus_id, r.amount, r.free_sheets, r.reason, r.has_error_log,
                  r.transfer_status, r.created_at, u.student_code, u.full_name,
                  rq.full_name AS requested_by_name, ap.full_name AS approved_by_name
           FROM print_refund r JOIN print_job j ON j.id = r.job_id
           LEFT JOIN app_user u ON u.id = r.user_id
           LEFT JOIN app_user rq ON rq.id = r.requested_by
           LEFT JOIN app_user ap ON ap.id = r.approved_by
           WHERE (CAST(:c AS uuid) IS NULL OR j.campus_id = CAST(:c AS uuid))
             AND (CAST(:tu AS date) IS NULL OR r.created_at >= CAST(:tu AS date))
             AND (CAST(:den AS date) IS NULL OR r.created_at < CAST(:den AS date) + 1)
           ORDER BY r.created_at DESC LIMIT 500""",
        {"c": campus_id, "tu": tu, "den": den},
    )
    # Thủ thư chỉ thấy cơ sở mình phụ trách
    return [x for x in rows if co_quyen_co_so(staff, x["campus_id"])]
