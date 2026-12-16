"""SQ-07 Hoàn tiền in lỗi.

Luồng: thủ thư đề xuất trên web → BE 2 (hỗ trợ, phê duyệt) gọi BE 1 kiểm tra và ghi nhận → BE 1 trả số tiền và mã
thanh toán gốc → BE 2 chuyển tiền thật. BE 1 giữ quy tắc vì nắm dữ liệu lệnh và log máy in.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import Connection

from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_tim_thay
from app.core.thoi_gian import thang_vn
from app.in_an.domain import mien_phi
from app.in_an.domain.quy_tac_hoan_tien import THONG_DIEP_HOAN_TIEN, DuLieuHoanTien, kiem_tra_hoan_tien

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
    job_id: str, amount: int | None, reason: str, requested_by: str, approved_by: str | None = None
) -> dict[str, Any]:
    """Ghi nhận hoàn tiền (một lần mỗi lệnh), hoàn luôn tờ miễn phí đã trừ.
    Trả mã thanh toán gốc để BE 2 hoàn đúng nguồn (PER_JOB) hoặc vào ví (WALLET)."""
    with db.tx() as c:
        db.exec("SELECT 1 FROM print_job WHERE id = :id FOR UPDATE", {"id": job_id}, c)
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
        r = db.one(
            """INSERT INTO print_refund (job_id, user_id, amount, free_sheets, reason, has_error_log, requested_by, approved_by)
               VALUES (:j, :u, :a, :f, :r, :log, :req, :appr) RETURNING *""",
            {
                "j": j["id"],
                "u": j["user_id"],
                "a": x["so_tien"],
                "f": free_sheets,
                "r": reason,
                "log": x["co_log_loi"],
                "req": requested_by,
                "appr": approved_by,
            },
            c,
        )
        assert r
        return {
            "refund_id": r["id"],
            "job_id": j["id"],
            "amount": r["amount"],
            "free_sheets": free_sheets,
            "payment_mode": j["payment_mode"],
            "payment_ref": j["payment_ref"],
            "hold_ref": j["hold_ref"],
            "user_id": j["user_id"],
        }
