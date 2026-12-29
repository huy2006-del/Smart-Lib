"""UC-10, SQ-11: phạt do BE 1 phát sinh (hoặc phần mềm thư viện khi tích hợp), BE 2 thu tiền.

Tích hợp: phí lấy từ phần mềm thư viện thành một khoản ILS_BALANCE; thu qua app xong thì báo lại (SIP2 Fee Paid).
Chốt 16/12/2026: thủ thư không được miễn phạt, chỉ quản trị.
"""

from __future__ import annotations

import logging
from typing import Any

from app.chung.be2.client import Be2Error
from app.chung.phu_thuoc import ctx
from app.core.audit import cung_giao_dich, ghi_audit
from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_co_quyen, khong_tim_thay
from app.thu_vien.data.tich_hop import thu_vien_ngoai
from app.thu_vien.domain.muon_tra import ma_ban_doc_ngoai

log = logging.getLogger("phat")


def dong_bo_phi(user_id: str) -> None:
    """Đồng bộ số phí còn nợ từ phần mềm thư viện (lỗi thì giữ số cũ, không chặn app)."""
    ils = thu_vien_ngoai()
    if ils.mode == "NONE":
        return
    try:
        info = ils.ban_doc(ma_ban_doc_ngoai(user_id))
        with db.tx() as c:
            cur = db.one(
                "SELECT * FROM fine WHERE user_id = :u AND fine_type = 'ILS_BALANCE' AND status = 'UNPAID' FOR UPDATE",
                {"u": user_id},
                c,
            )
            if cur and cur["payment_ref"]:
                return  # đang chờ thanh toán, không đổi số tiền giữa chừng
            if info.fee_amount > 0 and cur:
                db.exec(
                    "UPDATE fine SET amount = :a, updated_at = now() WHERE id = :id",
                    {"id": cur["id"], "a": info.fee_amount},
                    c,
                )
            elif info.fee_amount > 0:
                db.exec(
                    """INSERT INTO fine (user_id, fine_type, amount, note, ils_sync)
                       VALUES (:u, 'ILS_BALANCE', :a, 'Phí phạt theo phần mềm thư viện', 'NONE')""",
                    {"u": user_id, "a": info.fee_amount},
                    c,
                )
            elif cur:
                db.exec(
                    """UPDATE fine SET status = 'PAID', note = 'Đã thanh toán tại quầy (theo phần mềm thư viện)', updated_at = now()
                       WHERE id = :id""",
                    {"id": cur["id"]},
                    c,
                )
    except Exception as e:
        log.warning("Không đồng bộ được phí của %s: %s", user_id, e)


def cua_toi(u: AuthUser, status: str | None) -> list[dict[str, Any]]:
    dong_bo_phi(u.id)
    return db.many(
        """SELECT f.*, t.name AS title_name, l.due_date, l.returned_at
           FROM fine f LEFT JOIN loan l ON l.id = f.loan_id LEFT JOIN copy c ON c.id = l.copy_id LEFT JOIN title t ON t.id = c.title_id
           WHERE f.user_id = :u AND (CAST(:s AS text) IS NULL OR f.status = :s) ORDER BY f.created_at DESC""",
        {"u": u.id, "s": status},
    )


def ds_cua_ban_doc(staff: AuthUser, user_id: str, status: str | None) -> list[dict[str, Any]]:
    """Thủ thư xem khoản phạt của một bạn đọc tại quầy (để thu hoặc chuyển quản trị miễn)."""
    dong_bo_phi(user_id)
    loc_co_so = ""
    params: dict[str, Any] = {"u": user_id, "s": status}
    if staff.role == "LIBRARIAN":
        loc_co_so = "AND (f.loan_id IS NULL OR COALESCE(c.campus_id, l.borrow_campus_id) = ANY(CAST(:cs AS uuid[])))"
        params["cs"] = list(staff.campus_ids)
    return db.many(
        f"""SELECT f.*, t.name AS title_name, l.due_date, l.returned_at, c.barcode
            FROM fine f LEFT JOIN loan l ON l.id = f.loan_id LEFT JOIN copy c ON c.id = l.copy_id LEFT JOIN title t ON t.id = c.title_id
            WHERE f.user_id = :u AND (CAST(:s AS text) IS NULL OR f.status = :s)
              {loc_co_so}
            ORDER BY f.created_at DESC""",
        params,
    )


def tra(u: AuthUser, fine_id: str) -> dict[str, Any] | None:
    """Trả phạt. PER_JOB: tạo giao dịch MoMo/VietQR, BE 2 báo kết quả về /internal/payments/fines/{id}/succeeded.
    WALLET: trừ ví ngay. Phạt trễ hạn của sách chưa trả vẫn còn tăng nên chỉ trả được khi đã trả sách.
    Idempotency-Key sang BE 2 theo fine_id và số tiền nên bấm hai lần không bị thu hai lần."""
    f = db.one(
        "SELECT f.*, l.returned_at FROM fine f LEFT JOIN loan l ON l.id = f.loan_id WHERE f.id = :id", {"id": fine_id}
    )
    if not f or str(f["user_id"]) != u.id:
        raise khong_tim_thay("khoản phạt")
    if f["status"] == "PAID":
        return f
    if f["status"] != "UNPAID":
        raise AppError(409, "FINE_CLOSED", "Khoản phạt đã được miễn")
    if f["fine_type"] == "OVERDUE" and f["loan_id"] and not f["returned_at"]:
        raise AppError(409, "FINE_STILL_ACCRUING", "Vui lòng trả sách trước, tiền phạt đang được cộng theo ngày")
    key = f"fine:{fine_id}:{f['amount']}"
    if settings.PAYMENT_MODE == "PER_JOB":
        try:
            p = ctx.be2.tao_thanh_toan(
                userId=u.id,
                refType="FINE",
                refId=str(fine_id),
                amount=f["amount"],
                description="Smart-Lib trả phạt thư viện",
                idempotencyKey=key,
            )
        except Exception:
            raise AppError(503, "PAYMENT_UNAVAILABLE", "Cổng thanh toán đang bận, thử lại sau")
        db.exec(
            "UPDATE fine SET payment_ref = :p, updated_at = now() WHERE id = :id", {"id": fine_id, "p": p["paymentRef"]}
        )
        return {
            **f,
            "payment_ref": p["paymentRef"],
            "payment": {
                "payment_ref": p["paymentRef"],
                "pay_url": p["payUrl"],
                "qr_content": p["qrContent"],
                "expires_at": p["expiresAt"],
            },
        }
    try:
        payment_ref = ctx.be2.thu_phat(userId=u.id, fineId=str(fine_id), amount=f["amount"], idempotencyKey=key)[
            "paymentRef"
        ]
    except Be2Error as e:
        raise AppError(
            402 if e.status == 402 else 502,
            e.code,
            "Số dư ví không đủ, vui lòng nạp thêm" if e.status == 402 else "Ví đang bận, thử lại sau",
        )
    gan_ils = f["fine_type"] == "ILS_BALANCE"
    r = db.one(
        "UPDATE fine SET status = 'PAID', payment_ref = :p, ils_sync = :s, updated_at = now() "
        "WHERE id = :id AND status = 'UNPAID' RETURNING *",
        {"id": fine_id, "p": payment_ref, "s": "PENDING" if gan_ils else "NONE"},
    )
    if gan_ils:
        _bao_phan_mem_thu_vien(fine_id)
    return r or db.one("SELECT * FROM fine WHERE id = :id", {"id": fine_id})


def da_thanh_toan(fine_id: str, payment_ref: str, amount: int) -> dict[str, Any] | None:
    """BE 2 báo đã nhận tiền phạt (PER_JOB). Idempotent. Tích hợp thì báo lại phần mềm thư viện.
    Nếu khoản phạt đã được miễn (WAIVED) trước khi tiền về thì hoàn lại tiền về nguồn thanh toán."""
    f = db.one("SELECT * FROM fine WHERE id = :id", {"id": fine_id})
    if not f:
        raise khong_tim_thay("khoản phạt")
    if f["payment_ref"] != payment_ref:
        raise AppError(409, "PAYMENT_REF_MISMATCH", "Mã thanh toán không khớp khoản phạt")
    if f["status"] == "PAID":
        return f
    if f["status"] == "WAIVED":
        try:
            ctx.be2.hoan_tien(
                paymentRef=payment_ref,
                amount=amount,
                reason="FINE_WAIVED",
                idempotencyKey=f"fine:{fine_id}:waived-refund",
            )
        except Exception as e:  # noqa: BLE001
            log.warning("Hoàn tiền phạt đã miễn %s lỗi: %s", fine_id, e)
        ghi_audit(actorId=None, action="FINE_WAIVED_LATE_PAYMENT", targetType="FINE", targetId=str(fine_id))
        return f
    if amount != f["amount"]:
        raise AppError(422, "PAYMENT_AMOUNT_MISMATCH", "Số tiền nhận khác số tiền phạt")
    gan_ils = f["fine_type"] == "ILS_BALANCE"
    r = db.one(
        "UPDATE fine SET status = 'PAID', ils_sync = :s, updated_at = now() WHERE id = :id AND status = 'UNPAID' RETURNING *",
        {"id": fine_id, "s": "PENDING" if gan_ils else "NONE"},
    )
    if gan_ils:
        _bao_phan_mem_thu_vien(fine_id)
    return r or db.one("SELECT * FROM fine WHERE id = :id", {"id": fine_id})


def _bao_phan_mem_thu_vien(fine_id: Any) -> None:
    f = db.one("SELECT * FROM fine WHERE id = :id AND ils_sync = 'PENDING'", {"id": fine_id})
    if not f:
        return
    try:
        kq = thu_vien_ngoai().ghi_nhan_tra_phi(ma_ban_doc_ngoai(f["user_id"]), f["amount"], f["payment_ref"])
        if kq.ok:
            db.exec("UPDATE fine SET ils_sync = 'DONE' WHERE id = :id", {"id": fine_id})
        else:
            log.warning("Phần mềm thư viện từ chối ghi nhận phí %s: %s", fine_id, kq.message)
    except Exception as e:
        log.warning("Chưa báo được phần mềm thư viện khoản %s, sẽ thử lại: %s", fine_id, e)


def gui_lai_phi() -> None:
    """Job 10 phút: gửi lại các khoản đã thu mà chưa báo được phần mềm thư viện."""
    if not settings.SCHEDULER_ENABLED or thu_vien_ngoai().mode == "NONE":
        return

    def chay() -> None:
        for f in db.many("SELECT id FROM fine WHERE ils_sync = 'PENDING' LIMIT 200"):
            _bao_phan_mem_thu_vien(f["id"])

    db.with_job_lock("bao-phi-ils", chay)


@cung_giao_dich
def mien(staff: AuthUser, fine_id: str, ly_do: str, ip: str | None) -> dict[str, Any] | None:
    f = db.one("SELECT * FROM fine WHERE id = :id", {"id": fine_id})
    if not f:
        raise khong_tim_thay("khoản phạt")
    if f["status"] != "UNPAID":
        raise AppError(409, "FINE_CLOSED", "Khoản phạt không còn ở trạng thái chưa trả")
    if staff.role != "ADMIN":
        raise khong_co_quyen("Chỉ quản trị được miễn phạt")
    r = db.one(
        "UPDATE fine SET status = 'WAIVED', note = :n, updated_at = now() WHERE id = :id AND status = 'UNPAID' RETURNING *",
        {"id": fine_id, "n": ly_do},
    )
    ghi_audit(actorId=staff.id, action="FINE_WAIVE", targetType="FINE", targetId=str(fine_id), before=f, after=r, ip=ip)
    return r


@cung_giao_dich
def bao_mat(
    staff: AuthUser, copy_id: str, loai: str, so_tien: int, ghi_chu: str, ip: str | None
) -> dict[str, Any] | None:
    """Báo mất / hỏng sách: đóng lượt mượn, bản sách LOST, phát sinh phạt LOST / DAMAGED."""
    with db.tx() as c:
        copy = db.one("SELECT id, campus_id FROM copy WHERE id = :c FOR UPDATE", {"c": copy_id}, c)
        if not copy:
            raise khong_tim_thay("bản sách")
        if not co_quyen_co_so(staff, copy["campus_id"]):
            raise khong_co_quyen("Bạn không phụ trách cơ sở này")
        loan = db.one("SELECT * FROM loan WHERE copy_id = :c AND returned_at IS NULL FOR UPDATE", {"c": copy_id}, c)
        if not loan:
            raise AppError(409, "NO_OPEN_LOAN", "Bản sách không có lượt mượn đang mở")
        db.exec("UPDATE loan SET returned_at = now() WHERE id = :id", {"id": loan["id"]}, c)
        db.exec(
            "UPDATE copy SET status = :s WHERE id = :c",
            {"c": copy_id, "s": "LOST" if loai == "LOST" else "AVAILABLE"},
            c,
        )
        r = db.one(
            "INSERT INTO fine (loan_id, user_id, fine_type, amount, note) VALUES (:l, :u, :t, :a, :n) RETURNING *",
            {"l": loan["id"], "u": loan["user_id"], "t": loai, "a": so_tien, "n": ghi_chu},
            c,
        )
    ghi_audit(actorId=staff.id, action=f"COPY_{loai}", targetType="COPY", targetId=str(copy_id), after=r, ip=ip)
    return r
