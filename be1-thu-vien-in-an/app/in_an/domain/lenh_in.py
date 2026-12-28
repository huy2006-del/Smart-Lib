"""Lệnh in giữ lệnh (BRD 5.1, 5.3; SQ-03, SQ-04, SQ-06).

Hai cách thu tiền (PAYMENT_MODE):
 - PER_JOB (mặc định): trả từng lệnh qua MoMo/VietQR trước khi in. In thiếu hoặc hủy thì hoàn phần chênh về đúng nguồn.
 - WALLET: ví nội bộ giữ tiền khi gửi lệnh, trừ theo số tờ thực in (khi có giấy phép NHNN).
Nguyên tắc: đổi trạng thái trong DB trước (transaction), gọi tiền sang BE 2 sau với Idempotency-Key theo job_id.
Gọi BE 2 lỗi thì đánh dấu settlement = PENDING và job định kỳ gọi lại, không bao giờ trừ hoặc hoàn hai lần.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from datetime import timedelta
from typing import Any

from sqlalchemy import Connection

from app.chung.be2.client import Be2Error
from app.chung.phu_thuoc import ctx
from app.chung.thong_bao import ThongBaoDay
from app.core.audit import ghi_audit
from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_co_quyen, khong_tim_thay
from app.core.thoi_gian import bay_gio, thang_vn
from app.in_an.domain import mien_phi
from app.in_an.domain.tinh_to import chia_mien_phi, dem_trang_chon, sinh_ma_lenh, tinh_so_to, tinh_tien_tru
from app.may_in_su_co.data import su_co_repo

log = logging.getLogger("lenh_in")

# Lệnh có tiền cần quyết toán sau khi kết thúc: đã giữ tiền ví, hoặc đã trả tiền theo lệnh
CAN_QUYET_TOAN = "CASE WHEN hold_ref IS NOT NULL OR amount_paid > 0 THEN 'PENDING' ELSE 'DONE' END"


def _la_uuid(s: str) -> bool:
    try:
        uuid.UUID(s)
        return True
    except ValueError:
        return False


def _job(job_id: Any, c: Connection | None = None) -> dict[str, Any]:
    j = db.one("SELECT * FROM print_job WHERE id = :id", {"id": job_id}, c)
    if not j:
        raise khong_tim_thay("lệnh in")
    return j


# ===================== UC-12: xem trước và xem giá =====================


def bao_gia(u: AuthUser, t: dict[str, Any]) -> dict[str, Any]:
    user = db.one("SELECT id, user_group, status FROM app_user WHERE id = :id", {"id": u.id})
    if not user or user["status"] != "ACTIVE":
        raise AppError(403, "ACCOUNT_INACTIVE", "Tài khoản không được phép in")
    f = db.one("SELECT * FROM print_file WHERE id = :id", {"id": t["file_id"]})
    if not f or str(f["owner_id"]) != u.id or f["deleted_at"]:
        raise khong_tim_thay("file")
    if f["status"] != "READY":
        raise AppError(409, "FILE_NOT_READY", "File chưa xử lý xong")
    if not db.one("SELECT id FROM campus WHERE id = :id", {"id": t["campus_id"]}):
        raise khong_tim_thay("cơ sở")

    try:
        so_trang = dem_trang_chon(t.get("page_range"), f["page_count"])
    except ValueError as e:
        raise AppError(422, "INVALID_PAGE_RANGE", str(e)) from e
    tong_to = tinh_so_to(so_trang, t["copies"], t["duplex"])
    su_co = su_co_repo.dang_bat(t["campus_id"])

    free, paid, unit_price, total = 0, tong_to, 0, 0
    snapshot: str | None = None
    original_value: int | None = None
    quota: dict[str, Any] | None = None
    if su_co:
        # Chế độ in miễn phí khi sự cố: không trừ tờ miễn phí tháng, có hạn mức mỗi người (BRD 9)
        da_dung = su_co_repo.da_dung(su_co["id"], u.id)
        if da_dung + tong_to > su_co["per_user_sheet_limit"]:
            raise AppError(
                422,
                "INCIDENT_LIMIT_EXCEEDED",
                f"Đang chế độ sự cố, mỗi người tối đa {su_co['per_user_sheet_limit']} tờ",
                {"limit": su_co["per_user_sheet_limit"], "used": da_dung},
            )
        paid = 0
        try:
            g = ctx.be2.bao_gia(
                userId=u.id,
                userGroup=user["user_group"],
                paperSize=t["paper_size"],
                color=t["color"],
                duplex=t["duplex"],
                freeSheets=0,
                paidSheets=tong_to,
            )
            unit_price = g["unitPrice"]
            original_value = g["total"]
        except Exception:  # noqa: BLE001 - BE 2 có thể đang sập, vẫn cho in
            original_value = None
    else:
        quota = mien_phi.bo_dem(u.id, user["user_group"])
        chia = chia_mien_phi(tong_to, quota["remaining"], mien_phi.tuy_chon_hop_le(t["paper_size"], t["color"]))
        free, paid = chia["free"], chia["paid"]
        try:
            g = ctx.be2.bao_gia(
                userId=u.id,
                userGroup=user["user_group"],
                paperSize=t["paper_size"],
                color=t["color"],
                duplex=t["duplex"],
                freeSheets=free,
                paidSheets=paid,
            )
        except Exception as e:  # noqa: BLE001
            raise AppError(503, "PRICING_UNAVAILABLE", "Chưa lấy được bảng giá, vui lòng thử lại") from e
        unit_price, total, snapshot = g["unitPrice"], g["total"], g["priceSnapshotId"]

    q = db.one(
        """INSERT INTO print_quote (user_id, file_id, campus_id, copies, paper_size, color, duplex, page_range, pages_selected,
             sheets_planned, free_sheets, paid_sheets, unit_price, total, price_snapshot_id, incident_id, original_value, expires_at)
           VALUES (:u, :f, :c, :copies, :ps, :color, :duplex, :pr, :pages, :sheets, :free, :paid, :unit, :total, :snap, :inc,
                   :orig, now() + make_interval(mins => :ttl)) RETURNING *""",
        {
            "u": u.id,
            "f": t["file_id"],
            "c": t["campus_id"],
            "copies": t["copies"],
            "ps": t["paper_size"],
            "color": t["color"],
            "duplex": t["duplex"],
            "pr": t.get("page_range") or None,
            "pages": so_trang,
            "sheets": tong_to,
            "free": free,
            "paid": paid,
            "unit": unit_price,
            "total": total,
            "snap": snapshot,
            "inc": su_co["id"] if su_co else None,
            "orig": original_value,
            "ttl": settings.PRINT_QUOTE_TTL_MINUTES,
        },
    )
    assert q
    return {
        "quote_id": q["id"],
        "pages_selected": so_trang,
        "sheets": tong_to,
        "free_sheets": free,
        "paid_sheets": paid,
        "unit_price": unit_price,
        "total": total,
        "incident_mode": bool(su_co),
        "free_quota": (
            {"year_month": quota["year_month"], "granted": quota["granted"], "remaining": quota["remaining"]}
            if quota
            else None
        ),
        "expires_at": q["expires_at"],
    }


# ===================== UC-13: gửi lệnh và giữ tiền =====================


def tao_lenh(u: AuthUser, quote_id: str) -> dict[str, Any]:
    with db.tx() as c:
        q = db.one("SELECT * FROM print_quote WHERE id = :id FOR UPDATE", {"id": quote_id}, c)
        if not q or str(q["user_id"]) != u.id:
            raise khong_tim_thay("báo giá")
        if q["used_at"]:
            raise AppError(409, "QUOTE_USED", "Báo giá đã dùng, vui lòng xem giá lại")
        if q["expires_at"] < bay_gio():
            raise AppError(409, "QUOTE_EXPIRED", "Báo giá đã hết hạn, vui lòng xem giá lại")
        f = db.one("SELECT status, deleted_at FROM print_file WHERE id = :id", {"id": q["file_id"]}, c)
        if not f or f["status"] != "READY" or f["deleted_at"]:
            raise AppError(409, "FILE_NOT_READY", "File không còn sẵn sàng")
        user = db.one("SELECT user_group, status FROM app_user WHERE id = :id", {"id": u.id}, c)
        assert user
        if user["status"] != "ACTIVE":
            raise AppError(403, "ACCOUNT_INACTIVE", "Tài khoản không được phép in")

        month = thang_vn()
        if q["incident_id"]:
            su_co = su_co_repo.dang_bat(q["campus_id"], c)
            if not su_co or str(su_co["id"]) != str(q["incident_id"]):
                raise AppError(409, "QUOTE_STALE", "Chế độ sự cố đã thay đổi, vui lòng xem giá lại")
            db.exec("SELECT pg_advisory_xact_lock(hashtext(:k))", {"k": f"incident:{su_co['id']}:{u.id}"}, c)
            if su_co_repo.da_dung(su_co["id"], u.id, c) + q["sheets_planned"] > su_co["per_user_sheet_limit"]:
                raise AppError(422, "INCIDENT_LIMIT_EXCEEDED", "Vượt hạn mức in khi sự cố")
            su_co_repo.cong_dung(c, su_co["id"], u.id, q["sheets_planned"], 0)
        else:
            if su_co_repo.dang_bat(q["campus_id"], c):
                raise AppError(409, "QUOTE_STALE", "Chế độ sự cố vừa được bật, vui lòng xem giá lại")
            if q["free_sheets"] > 0:
                mien_phi.bo_dem(u.id, user["user_group"], month, c, True)
                if not mien_phi.giu(c, u.id, month, q["free_sheets"]):
                    raise AppError(409, "QUOTE_STALE", "Số tờ miễn phí đã thay đổi, vui lòng xem giá lại")
        db.exec("UPDATE print_quote SET used_at = now() WHERE id = :id", {"id": q["id"]}, c)
        co_tien = q["total"] > 0
        mode = settings.PAYMENT_MODE
        status = "HELD" if not co_tien else ("AWAITING_PAYMENT" if mode == "PER_JOB" else "PENDING_HOLD")
        # Chờ trả tiền thì hết hạn sau PRINT_PAYMENT_TIMEOUT_MINUTES; đã trả/giữ tiền thì chờ in PRINT_JOB_HOLD_HOURS
        phut = (
            settings.PRINT_PAYMENT_TIMEOUT_MINUTES
            if status == "AWAITING_PAYMENT"
            else settings.PRINT_JOB_HOLD_HOURS * 60
        )
        job = db.one(
            """INSERT INTO print_job (code, user_id, file_id, quote_id, campus_id, copies, paper_size, color, duplex, page_range,
                 sheets_planned, free_sheets_held, unit_price, amount_held, price_snapshot_id, quota_month, status, incident_mode,
                 incident_id, payment_mode, expires_at)
               VALUES (:code, :u, :f, :q, :c, :copies, :ps, :color, :duplex, :pr, :sheets, :free, :unit, :amount, :snap, :month,
                       :status, :im, :inc, :mode, now() + make_interval(mins => :phut)) RETURNING *""",
            {
                "code": _ma_moi(c),
                "u": u.id,
                "f": q["file_id"],
                "q": q["id"],
                "c": q["campus_id"],
                "copies": q["copies"],
                "ps": q["paper_size"],
                "color": q["color"],
                "duplex": q["duplex"],
                "pr": q["page_range"],
                "sheets": q["sheets_planned"],
                "free": q["free_sheets"],
                "unit": q["unit_price"],
                "amount": q["total"],
                "snap": q["price_snapshot_id"],
                "month": month,
                "status": status,
                "im": bool(q["incident_id"]),
                "inc": q["incident_id"],
                "mode": mode,
                "phut": phut,
            },
            c,
        )
        assert job
        # File sống ít nhất tới khi lệnh có thể hết hạn (kể cả sau khi trả tiền)
        han_file = bay_gio() + timedelta(hours=settings.PRINT_JOB_HOLD_HOURS, minutes=phut)
        db.exec(
            "UPDATE print_file SET delete_after = GREATEST(delete_after, CAST(:h AS timestamptz) + interval '1 hour') "
            "WHERE id = :id",
            {"id": q["file_id"], "h": han_file},
            c,
        )

    if job["status"] == "HELD":
        return hien_thi(job)
    if job["status"] == "AWAITING_PAYMENT":
        return _tao_thanh_toan(job)
    return _giu_tien(job)


def _tao_thanh_toan(job: dict[str, Any]) -> dict[str, Any]:
    """PER_JOB: tạo giao dịch MoMo/VietQR cho lệnh. Lỗi thì hủy lệnh và nhả tờ miễn phí, app gửi lại sau."""
    try:
        p = ctx.be2.tao_thanh_toan(
            userId=str(job["user_id"]),
            refType="PRINT_JOB",
            refId=str(job["id"]),
            amount=job["amount_held"],
            description=f"Smart-Lib in {job['code']}",
            idempotencyKey=f"{job['id']}:pay",
        )
    except Exception as e:  # noqa: BLE001
        ket_thuc_chua_in(job["id"], "CANCELLED", "PAYMENT_UNAVAILABLE")
        log.warning("Tạo thanh toán lệnh %s lỗi: %s", job["code"], e)
        raise AppError(
            503,
            "PAYMENT_UNAVAILABLE",
            "Cổng thanh toán đang bận, vui lòng gửi lại lệnh sau",
            {"job_id": str(job["id"])},
        ) from e
    r = db.one(
        "UPDATE print_job SET payment_ref = :p WHERE id = :id RETURNING *", {"id": job["id"], "p": p["paymentRef"]}
    )
    assert r
    return {
        **hien_thi(r),
        "payment": {
            "payment_ref": p["paymentRef"],
            "pay_url": p["payUrl"],
            "qr_content": p["qrContent"],
            "expires_at": p["expiresAt"],
        },
    }


def da_thanh_toan(job_id: str, payment_ref: str, amount: int) -> dict[str, Any]:
    """BE 2 báo đã nhận tiền của lệnh (IPN MoMo/ngân hàng đã kiểm chữ ký). Idempotent."""
    muon = trung = False
    with db.tx() as c:
        j = db.one("SELECT * FROM print_job WHERE id = :id FOR UPDATE", {"id": job_id}, c)
        if not j:
            raise khong_tim_thay("lệnh in")
        if j["payment_ref"] != payment_ref:
            raise AppError(409, "PAYMENT_REF_MISMATCH", "Mã thanh toán không khớp lệnh in")
        if j["amount_paid"] > 0:
            trung = True
        elif amount != j["amount_held"]:
            raise AppError(
                422,
                "PAYMENT_AMOUNT_MISMATCH",
                "Số tiền nhận khác số tiền lệnh",
                {"expected": j["amount_held"], "received": amount},
            )
        elif j["status"] == "AWAITING_PAYMENT":
            db.exec(
                "UPDATE print_job SET status = 'HELD', amount_paid = :a, expires_at = now() + make_interval(hours => :h) "
                "WHERE id = :id",
                {"id": job_id, "a": amount, "h": settings.PRINT_JOB_HOLD_HOURS},
                c,
            )
        else:
            # Tiền về sau khi lệnh đã hủy/hết hạn: ghi nhận rồi hoàn toàn bộ
            db.exec(
                "UPDATE print_job SET amount_paid = :a, settlement = 'PENDING' WHERE id = :id",
                {"id": job_id, "a": amount},
                c,
            )
            muon = True
    if muon:
        quyet_toan(job_id)
    elif not trung:
        try:
            ctx.thong_bao.gui(
                ThongBaoDay(
                    user_id=str(j["user_id"]),
                    kind="PRINT_PAID",
                    title=f"Lệnh {j['code']} đã thanh toán",
                    body="Đến máy in, mở app và quét mã QR trên máy để in",
                    data={"job_id": str(job_id)},
                )
            )
        except Exception as e:  # noqa: BLE001
            log.warning("Gửi thông báo PRINT_PAID cho lệnh %s lỗi: %s", job_id, e)
    return hien_thi(_job(job_id))


def thanh_toan_loi(job_id: str, payment_ref: str) -> dict[str, Any]:
    """BE 2 báo giao dịch thất bại hoặc người dùng hủy trên MoMo."""
    j = _job(job_id)
    if j["payment_ref"] != payment_ref:
        raise AppError(409, "PAYMENT_REF_MISMATCH", "Mã thanh toán không khớp lệnh in")
    ket_thuc_chua_in(job_id, "CANCELLED", "PAYMENT_FAILED", chi_tu=("AWAITING_PAYMENT",))
    return hien_thi(_job(job_id))


def _giu_tien(job: dict[str, Any], lan: int = 0) -> dict[str, Any]:
    """Gọi BE 2 giữ tiền. Không đủ tiền → HOLD_FAILED (giữ lệnh để nạp thêm rồi giữ lại, UC-15)."""
    try:
        hold_ref = ctx.be2.giu_tien(
            userId=str(job["user_id"]),
            refType="PRINT_JOB",
            refId=str(job["id"]),
            amount=job["amount_held"],
            idempotencyKey=f"{job['id']}:hold:{lan}",
        )["holdRef"]
    except Exception as e:  # noqa: BLE001
        thieu_tien = isinstance(e, Be2Error) and e.status == 402
        with db.tx() as c:
            j = db.one("SELECT * FROM print_job WHERE id = :id FOR UPDATE", {"id": job["id"]}, c)
            if j and j["status"] in ("PENDING_HOLD", "HOLD_FAILED"):
                if j["free_sheets_held"] > 0:
                    mien_phi.chot(c, j["user_id"], j["quota_month"], j["free_sheets_held"], 0)
                db.exec(
                    "UPDATE print_job SET status = 'HOLD_FAILED', free_sheets_held = 0, status_reason = :r WHERE id = :id",
                    {"id": job["id"], "r": "INSUFFICIENT_FUNDS" if thieu_tien else "WALLET_UNAVAILABLE"},
                    c,
                )
        if thieu_tien:
            raise AppError(
                402,
                "INSUFFICIENT_FUNDS",
                "Số dư ví không đủ. Bạn có thể nạp thêm rồi giữ lại lệnh, hoặc nạp tại máy in",
                {"job_id": str(job["id"]), "code": job["code"], "amount_needed": job["amount_held"]},
            ) from e
        if not isinstance(e, Be2Error):
            log.error("Giữ tiền lệnh %s lỗi: %s", job["code"], e)
        raise AppError(
            503, "WALLET_UNAVAILABLE", "Ví đang bận, vui lòng thử giữ lại lệnh sau", {"job_id": str(job["id"])}
        ) from e
    r = db.one(
        "UPDATE print_job SET status = 'HELD', hold_ref = :h, status_reason = NULL "
        "WHERE id = :id AND status IN ('PENDING_HOLD','HOLD_FAILED') RETURNING *",
        {"id": job["id"], "h": hold_ref},
    )
    return hien_thi(r or job)


def thu_giu_lai(job_id: str, kiem_tra: Callable[[dict[str, Any]], None]) -> dict[str, Any]:
    """Giữ lại tiền cho lệnh HOLD_FAILED sau khi nạp thêm (từ app hoặc tại máy in)."""
    with db.tx() as c:
        j = db.one("SELECT * FROM print_job WHERE id = :id FOR UPDATE", {"id": job_id}, c)
        if not j:
            raise khong_tim_thay("lệnh in")
        kiem_tra(j)
        if j["status"] == "HELD":
            return hien_thi(j)
        if j["status"] != "HOLD_FAILED":
            raise AppError(409, "JOB_NOT_RETRYABLE", "Lệnh không ở trạng thái chờ giữ tiền")
        if j["expires_at"] < bay_gio():
            raise AppError(409, "JOB_EXPIRED", "Lệnh đã hết hạn")
        # Tính lại tờ miễn phí còn được hưởng (có thể đã sang tháng mới)
        user = db.one("SELECT user_group FROM app_user WHERE id = :id", {"id": j["user_id"]}, c)
        assert user
        month = thang_vn()
        quota = mien_phi.bo_dem(j["user_id"], user["user_group"], month, c, True)
        q = db.one("SELECT free_sheets FROM print_quote WHERE id = :id", {"id": j["quote_id"]}, c)
        assert q
        free = min(q["free_sheets"], quota["remaining"])
        if free > 0:
            mien_phi.giu(c, j["user_id"], month, free)
        amount = (j["sheets_planned"] - free) * j["unit_price"]
        job = db.one(
            """UPDATE print_job SET free_sheets_held = :free, amount_held = :a, quota_month = :m,
                 settlement_attempts = settlement_attempts + 1,
                 status = CASE WHEN CAST(:a AS numeric) = 0 THEN 'HELD' ELSE status END
               WHERE id = :id RETURNING *""",
            {"id": j["id"], "free": free, "a": amount, "m": month},
            c,
        )
        assert job
    if job["status"] == "HELD":
        return hien_thi(job)
    return _giu_tien(job, job["settlement_attempts"])


# ===================== UC-16: theo dõi, hủy =====================


def cua_toi(u: AuthUser, status: str | None = None) -> list[dict[str, Any]]:
    rows = db.many(
        """SELECT j.*, f.original_name FROM print_job j JOIN print_file f ON f.id = j.file_id
           WHERE j.user_id = :u AND (CAST(:s AS text) IS NULL OR j.status = :s) ORDER BY j.created_at DESC LIMIT 100""",
        {"u": u.id, "s": status},
    )
    return [hien_thi(r) for r in rows]


def chi_tiet(u: AuthUser, id: str) -> dict[str, Any]:
    """Chủ lệnh thấy đủ; nhân sự thấy thông tin giao dịch, KHÔNG thấy tên/nội dung file (BRD 8)."""
    j = db.one(
        """SELECT j.*, f.original_name, f.page_count FROM print_job j JOIN print_file f ON f.id = j.file_id
                  WHERE j.id = :id OR j.code = :code""",
        {"id": id if _la_uuid(id) else None, "code": id},
    )
    if not j:
        raise khong_tim_thay("lệnh in")
    la_chu = str(j["user_id"]) == u.id
    if not la_chu and not (u.role and co_quyen_co_so(u, j["campus_id"])):
        raise khong_tim_thay("lệnh in")
    events = db.many(
        "SELECT event_id, event_type, sheets, detail, occurred_at FROM print_event WHERE job_id = :id "
        "ORDER BY occurred_at",
        {"id": j["id"]},
    )
    out: dict[str, Any] = {**hien_thi(j), "events": events}
    if not la_chu:
        out.pop("original_name", None)
    return out


def huy(u: AuthUser, id: str) -> dict[str, Any]:
    j = db.one("SELECT user_id FROM print_job WHERE id = :id", {"id": id}) if _la_uuid(id) else None
    if not j or str(j["user_id"]) != u.id:
        raise khong_tim_thay("lệnh in")
    if not ket_thuc_chua_in(id, "CANCELLED", "USER_CANCELLED"):
        raise AppError(409, "JOB_NOT_CANCELLABLE", "Lệnh đã được nhả tại máy hoặc đã kết thúc, không hủy được")
    quyet_toan(id)
    return hien_thi(_job(id))


def ds_quan_tri(
    staff: AuthUser,
    campus_id: str,
    status: str | None = None,
    user_id: str | None = None,
    tu: str | None = None,
    den: str | None = None,
) -> list[dict[str, Any]]:
    if not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    rows = db.many(
        """SELECT j.*, u.student_code, u.full_name FROM print_job j JOIN app_user u ON u.id = j.user_id
           WHERE j.campus_id = :c AND (CAST(:s AS text) IS NULL OR j.status = :s)
             AND (CAST(:u AS uuid) IS NULL OR j.user_id = CAST(:u AS uuid))
             AND (CAST(:tu AS date) IS NULL OR j.created_at >= CAST(:tu AS date))
             AND (CAST(:den AS date) IS NULL OR j.created_at < CAST(:den AS date) + 1)
           ORDER BY j.created_at DESC LIMIT 500""",
        {"c": campus_id, "s": status, "u": user_id, "tu": tu, "den": den},
    )
    return [{**hien_thi(r), "student_code": r["student_code"], "full_name": r["full_name"]} for r in rows]


# ===================== SQ-04: sự kiện in từ agent (qua BE 2) =====================


def ghi_su_kien(events: list[dict[str, Any]]) -> dict[str, Any]:
    """Ghi sự kiện in từ agent (BE 2 chuyển về); chống trùng theo event_id; DONE/JAM... thì chốt lệnh và quyết toán."""
    results: list[dict[str, Any]] = []
    can_quyet_toan: list[str] = []
    for ev in sorted(events, key=lambda e: e["occurred_at"]):
        r = _ghi_mot_su_kien(ev, can_quyet_toan)
        results.append({"event_id": ev["event_id"], **r})
    for id in dict.fromkeys(can_quyet_toan):
        quyet_toan(id)
    return {"results": results}


def _ghi_mot_su_kien(ev: dict[str, Any], can_quyet_toan: list[str]) -> dict[str, Any]:
    with db.tx() as c:
        j = db.one("SELECT * FROM print_job WHERE id = :id FOR UPDATE", {"id": ev["job_id"]}, c)
        # Chỉ nhận sự kiện của lệnh đã nhả tới đúng máy đó (bản 1.5 mới có nhả offline tại agent)
        if not j or not j["printer_id"]:
            return {"accepted": False, "reason": "JOB_NOT_RELEASED"}
        if ev.get("printer_id") and ev["printer_id"] != j["printer_id"]:
            return {"accepted": False, "reason": "PRINTER_MISMATCH"}
        sheets = max(0, int(ev.get("sheets") or 0))
        ins = db.exec(
            """INSERT INTO print_event (event_id, job_id, printer_id, event_type, sheets, detail, occurred_at)
               VALUES (:e, :j, :p, :t, :s, :d, :o) ON CONFLICT (event_id) DO NOTHING""",
            {
                "e": ev["event_id"],
                "j": ev["job_id"],
                "p": ev.get("printer_id") or j["printer_id"],
                "t": ev["event_type"],
                "s": sheets,
                "d": ev.get("detail"),
                "o": ev["occurred_at"],
            },
            c,
        )
        if not ins:
            return {"accepted": True, "reason": "DUPLICATE"}
        if j["status"] not in ("RELEASED", "PRINTING"):
            return {"accepted": True, "reason": "JOB_ALREADY_FINISHED"}
        printed = min(j["sheets_planned"], max(j["sheets_printed"], sheets))
        if ev["event_type"] in ("PROGRESS", "RELEASED"):
            db.exec(
                "UPDATE print_job SET status = 'PRINTING', sheets_printed = :p WHERE id = :id",
                {"id": j["id"], "p": printed},
                c,
            )
            return {"accepted": True}
        xong = ev["event_type"] == "DONE" or printed >= j["sheets_planned"]
        if xong:
            so_to = min(j["sheets_planned"], sheets or j["sheets_planned"]) if ev["event_type"] == "DONE" else printed
            _chot_lenh(c, j, so_to, "COMPLETED", ev["event_type"])
        else:
            _chot_lenh(c, j, printed, "PARTIAL", ev["event_type"])
        can_quyet_toan.append(str(j["id"]))
        return {"accepted": True}


def _chot_lenh(c: Connection, j: dict[str, Any], printed: int, status: str, reason: str) -> None:
    """Chốt lệnh: tờ miễn phí dùng thật, tiền trừ theo số tờ thực in, file xóa ngay."""
    t = tinh_tien_tru(printed, j["free_sheets_held"], j["unit_price"], j["amount_held"])
    if j["incident_id"]:
        q = db.one("SELECT original_value, sheets_planned FROM print_quote WHERE id = :id", {"id": j["quote_id"]}, c)
        goc = (
            round(q["original_value"] * printed / q["sheets_planned"])
            if q and q["original_value"] and q["sheets_planned"]
            else 0
        )
        su_co_repo.cong_dung(c, j["incident_id"], j["user_id"], printed - j["sheets_planned"], goc)
        db.exec(
            """INSERT INTO incident_print (event_id, incident_id, user_id, print_job_id, sheets, original_value, occurred_at)
                   VALUES (:e, :i, :u, :j, :s, :v, now()) ON CONFLICT DO NOTHING""",
            {"e": f"job:{j['id']}", "i": j["incident_id"], "u": j["user_id"], "j": j["id"], "s": printed, "v": goc},
            c,
        )
    elif j["free_sheets_held"] > 0:
        mien_phi.chot(c, j["user_id"], j["quota_month"], j["free_sheets_held"], t["free_used"])
    db.exec(
        f"""UPDATE print_job SET status = :st, sheets_printed = :p, free_sheets_used = :fu, amount_captured = :a,
              status_reason = :r, finished_at = now(), settlement = {CAN_QUYET_TOAN} WHERE id = :id""",
        {
            "id": j["id"],
            "st": status,
            "p": printed,
            "fu": 0 if j["incident_id"] else t["free_used"],
            "a": t["amount"],
            "r": reason if status == "PARTIAL" else None,
        },
        c,
    )
    db.exec("UPDATE print_file SET delete_after = now() WHERE id = :id", {"id": j["file_id"]}, c)
    if status == "PARTIAL":
        body = (
            "Phần chưa in được hoàn tự động về tài khoản đã thanh toán."
            if j["payment_mode"] == "PER_JOB"
            else "Bạn chỉ bị trừ phần đã in. Gửi lệnh mới cho phần còn lại khi máy sẵn sàng."
        )
        try:
            ctx.thong_bao.gui(
                ThongBaoDay(
                    user_id=str(j["user_id"]),
                    kind="PRINT_PARTIAL",
                    title=f"Lệnh {j['code']} in được {printed}/{j['sheets_planned']} tờ",
                    body=body,
                    data={"job_id": str(j["id"])},
                )
            )
        except Exception as e:  # noqa: BLE001
            log.warning("Gửi thông báo PRINT_PARTIAL cho lệnh %s lỗi: %s", j["id"], e)


def ket_thuc_chua_in(
    job_id: Any,
    status: str,
    reason: str,
    chi_tu: tuple[str, ...] = ("AWAITING_PAYMENT", "HELD", "HOLD_FAILED", "PENDING_HOLD"),
) -> dict[str, Any] | None:
    """Kết thúc lệnh chưa in (hủy, hết hạn): nhả tờ miễn phí, hạn mức sự cố, đánh dấu nhả tiền.
    Trả None nếu lệnh không còn ở trạng thái cho phép (ví dụ vừa được nhả tại máy)."""
    with db.tx() as c:
        j = db.one(
            "SELECT * FROM print_job WHERE id = :id AND status = ANY(:tu) FOR UPDATE",
            {"id": job_id, "tu": list(chi_tu)},
            c,
        )
        if not j:
            return None
        if status == "CANCELLED" and j["status"] == "PENDING_HOLD":
            return None
        if j["incident_id"]:
            su_co_repo.cong_dung(c, j["incident_id"], j["user_id"], -j["sheets_planned"], 0)
        elif j["free_sheets_held"] > 0:
            mien_phi.chot(c, j["user_id"], j["quota_month"], j["free_sheets_held"], 0)
        db.exec(
            f"""UPDATE print_job SET status = :s, status_reason = :r, finished_at = now(), settlement = {CAN_QUYET_TOAN}
                    WHERE id = :id""",
            {"id": j["id"], "s": status, "r": reason},
            c,
        )
        db.exec("UPDATE print_file SET delete_after = now() WHERE id = :id", {"id": j["file_id"]}, c)
        return j


def quyet_toan(job_id: Any) -> None:
    """Quyết toán sau khi lệnh kết thúc. Idempotent theo job_id.
    - WALLET: trừ theo số tờ thực in (COMPLETED/PARTIAL) hoặc nhả khoản giữ (CANCELLED/EXPIRED).
    - PER_JOB: hoàn phần đã trả mà không in (in thiếu, hủy, hết hạn, tiền về muộn) về đúng nguồn thanh toán."""
    j = db.one("SELECT * FROM print_job WHERE id = :id AND settlement = 'PENDING'", {"id": job_id})
    if not j:
        return
    try:
        da_in = j["status"] in ("COMPLETED", "PARTIAL")
        if j["payment_mode"] == "WALLET" and j["hold_ref"]:
            if da_in:
                ctx.be2.tru_tien(j["hold_ref"], j["amount_captured"], f"{j['id']}:capture")
            else:
                ctx.be2.nha_tien(j["hold_ref"], f"{j['id']}:release")
            db.exec("UPDATE print_job SET settlement = 'DONE' WHERE id = :id", {"id": j["id"]})
        else:
            hoan = j["amount_paid"] - (j["amount_captured"] if da_in else 0)
            if hoan > 0 and j["payment_ref"]:
                ctx.be2.hoan_tien(
                    paymentRef=j["payment_ref"],
                    amount=hoan,
                    reason="PRINT_PARTIAL" if da_in else f"JOB_{j['status']}",
                    idempotencyKey=f"{j['id']}:auto-refund",
                )
            with db.atomic():
                moi = db.exec(
                    "UPDATE print_job SET settlement = 'DONE', amount_refunded = :h "
                    "WHERE id = :id AND settlement = 'PENDING'",
                    {"id": j["id"], "h": max(hoan, 0)},
                )
                if moi and hoan > 0:
                    ghi_audit(actorId=None, action="PRINT_REFUND_AUTO", targetType="PRINT_JOB", targetId=str(j["id"]))
    except Exception as e:  # noqa: BLE001
        db.exec("UPDATE print_job SET settlement_attempts = settlement_attempts + 1 WHERE id = :id", {"id": j["id"]})
        log.warning("Quyết toán lệnh %s chưa xong, sẽ thử lại: %s", j["code"], e)


# ===================== SQ-06: hết hạn =====================


def xu_ly_het_han() -> int:
    ds = db.many("""SELECT id, user_id, code, status FROM print_job
                    WHERE status IN ('AWAITING_PAYMENT','HELD','HOLD_FAILED') AND expires_at < now() LIMIT 500""")
    n = 0
    for r in ds:
        chua_tra = r["status"] == "AWAITING_PAYMENT"
        j = ket_thuc_chua_in(r["id"], "EXPIRED", "PAYMENT_TIMEOUT" if chua_tra else "HOLD_TIMEOUT")
        if not j:
            continue  # vừa được nhả tại máy
        n += 1
        quyet_toan(r["id"])
        if chua_tra:
            continue
        body = (
            "Tiền đã trả được hoàn về tài khoản thanh toán"
            if j["payment_mode"] == "PER_JOB"
            else "Tiền giữ tạm đã được nhả lại vào ví"
        )
        try:
            ctx.thong_bao.gui(
                ThongBaoDay(
                    user_id=str(r["user_id"]),
                    kind="PRINT_EXPIRED",
                    title=f"Lệnh in {r['code']} đã hết hạn",
                    body=body,
                    data={"job_id": str(r["id"])},
                )
            )
        except Exception as e:  # noqa: BLE001
            log.warning("Gửi thông báo PRINT_EXPIRED cho lệnh %s lỗi: %s", r["id"], e)
    return n


def quyet_toan_ton() -> None:
    for r in db.many(
        "SELECT id FROM print_job WHERE settlement = 'PENDING' AND settlement_attempts < 50 "
        "ORDER BY finished_at LIMIT 200"
    ):
        quyet_toan(r["id"])


def ds_lenh_treo(staff: AuthUser, gio: int = 2) -> list[dict[str, Any]]:
    """Lệnh nhả tại máy mà agent mất liên lạc quá lâu: cảnh báo để thủ thư kiểm tra (không tự trừ tiền)."""
    rows = db.many(
        """SELECT id, code, campus_id, printer_id, printer_name, released_at, sheets_printed, sheets_planned
                      FROM print_job WHERE status IN ('RELEASED','PRINTING') AND released_at < now() - make_interval(hours => :g)""",
        {"g": gio},
    )
    return [r for r in rows if co_quyen_co_so(staff, r["campus_id"])]


# ===================== tiện ích =====================


def _ma_moi(c: Connection) -> str:
    for _ in range(10):
        code = sinh_ma_lenh()
        if not db.one("SELECT 1 FROM print_job WHERE code = :c", {"c": code}, c):
            return code
    raise RuntimeError("Không sinh được mã lệnh")


_TRUONG = (
    "id",
    "code",
    "status",
    "status_reason",
    "campus_id",
    "printer_id",
    "file_id",
    "original_name",
    "copies",
    "paper_size",
    "color",
    "duplex",
    "page_range",
    "sheets_planned",
    "sheets_printed",
    "free_sheets_held",
    "free_sheets_used",
    "unit_price",
    "amount_held",
    "amount_captured",
    "payment_mode",
    "amount_paid",
    "amount_refunded",
    "printer_name",
    "incident_mode",
    "expires_at",
    "released_at",
    "finished_at",
    "created_at",
)


def hien_thi(j: dict[str, Any]) -> dict[str, Any]:
    return {k: j.get(k) for k in _TRUONG}
