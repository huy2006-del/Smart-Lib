"""UC-08: đặt trước sách đang có người mượn, báo khi có sách."""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import Connection

from app.chung.phu_thuoc import ctx
from app.chung.thong_bao import ThongBaoDay
from app.core.bao_mat import AuthUser
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_tim_thay

log = logging.getLogger("dat_truoc")


def dat(u: AuthUser, title_id: str, campus_id: str) -> dict[str, Any]:
    p = {"t": title_id, "c": campus_id, "u": u.id}
    user = db.one("SELECT status FROM app_user WHERE id = :u", p)
    if not user or user["status"] != "ACTIVE":
        raise AppError(403, "ACCOUNT_INACTIVE", "Tài khoản không được phép đặt trước")
    if not db.one("SELECT id, material_type FROM title WHERE id = :t", p):
        raise khong_tim_thay("đầu sách")
    co_san = db.one("SELECT count(*) AS n FROM copy WHERE title_id = :t AND campus_id = :c AND status = 'AVAILABLE'", p)
    if co_san and co_san["n"] > 0:
        raise AppError(409, "COPY_AVAILABLE", "Sách đang có sẵn tại cơ sở, bạn có thể mượn ngay")
    tong = db.one("SELECT count(*) AS n FROM copy WHERE title_id = :t AND campus_id = :c AND status <> 'LOST'", p)
    if not tong or tong["n"] == 0:
        raise AppError(422, "NO_COPY_AT_CAMPUS", "Cơ sở này không có bản sách nào")
    if db.one(
        "SELECT 1 FROM loan l JOIN copy c ON c.id = l.copy_id WHERE l.user_id = :u AND c.title_id = :t AND l.returned_at IS NULL",
        p,
    ):
        raise AppError(409, "ALREADY_BORROWED", "Bạn đang mượn đầu sách này")
    r = db.one("INSERT INTO reservation (title_id, user_id, pickup_campus_id) VALUES (:t, :u, :c) RETURNING *", p)
    assert r
    return {**r, "queue_position": vi_tri(r["id"])}


def vi_tri(reservation_id: Any) -> int:
    r = db.one(
        """SELECT count(*) AS n FROM reservation r2, reservation r
           WHERE r.id = :id AND r2.title_id = r.title_id AND r2.pickup_campus_id = r.pickup_campus_id
             AND r2.status = 'WAITING' AND r2.created_at <= r.created_at""",
        {"id": reservation_id},
    )
    return int(r["n"]) if r else 0


def cua_toi(u: AuthUser) -> list[dict[str, Any]]:
    return db.many(
        """SELECT r.*, t.name AS title_name,
             CASE WHEN r.status = 'WAITING' THEN (
               SELECT count(*) FROM reservation r2 WHERE r2.title_id = r.title_id AND r2.pickup_campus_id = r.pickup_campus_id
                 AND r2.status = 'WAITING' AND r2.created_at <= r.created_at) END AS queue_position
           FROM reservation r JOIN title t ON t.id = r.title_id
           WHERE r.user_id = :u ORDER BY r.created_at DESC LIMIT 100""",
        {"u": u.id},
    )


def huy(u: AuthUser, id: str) -> dict[str, Any]:
    with db.tx() as c:
        r = db.one("SELECT * FROM reservation WHERE id = :id FOR UPDATE", {"id": id}, c)
        if not r or str(r["user_id"]) != u.id:
            raise khong_tim_thay("lượt đặt trước")
        if r["status"] not in ("WAITING", "READY"):
            raise AppError(409, "RESERVATION_CLOSED", "Lượt đặt trước đã kết thúc")
        db.exec("UPDATE reservation SET status = 'CANCELLED' WHERE id = :id", {"id": id}, c)
        if r["status"] == "READY" and r["copy_id"]:
            chuyen_ban_sach_dang_giu(c, r["copy_id"])
    return {"id": id, "status": "CANCELLED"}


def giu_cho_nguoi_ke_tiep(c: Connection, copy_id: Any, title_id: Any, campus_id: Any) -> dict[str, Any] | None:
    """Bản sách vừa được trả hoặc thôi giữ: nếu có người chờ tại cơ sở thì giữ cho người đầu hàng đợi
    (READY, hạn lấy RESERVATION_HOLD_DAYS ngày) và báo cho họ."""
    nxt = db.one(
        """SELECT id, user_id FROM reservation WHERE title_id = :t AND pickup_campus_id = :c AND status = 'WAITING'
           ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED""",
        {"t": title_id, "c": campus_id},
        c,
    )
    if not nxt:
        return None
    db.exec(
        "UPDATE reservation SET status = 'READY', copy_id = :cp, hold_until = now() + make_interval(days => :d) WHERE id = :id",
        {"id": nxt["id"], "cp": copy_id, "d": settings.RESERVATION_HOLD_DAYS},
        c,
    )
    db.exec("UPDATE copy SET status = 'ON_HOLD' WHERE id = :cp", {"cp": copy_id}, c)
    ins = db.exec(
        "INSERT INTO notification_log (user_id, kind, ref_id) VALUES (:u, 'RESERVED_READY', :r) ON CONFLICT DO NOTHING",
        {"u": nxt["user_id"], "r": str(nxt["id"])},
        c,
    )
    if ins:
        try:
            ctx.thong_bao.gui(
                ThongBaoDay(
                    str(nxt["user_id"]),
                    "RESERVED_READY",
                    "Sách bạn đặt đã có",
                    "Mời bạn đến thư viện nhận sách",
                    {"reservation_id": str(nxt["id"])},
                )
            )
        except Exception as e:  # noqa: BLE001
            log.warning("Gửi thông báo đặt trước %s thất bại: %s", nxt["id"], e)
    return nxt


def chuyen_ban_sach_dang_giu(c: Connection, copy_id: Any) -> None:
    """Bản sách đang giữ bị bỏ (hủy / hết hạn): chuyển cho người kế tiếp hoặc trả về kệ."""
    cp = db.one("SELECT id, title_id, campus_id FROM copy WHERE id = :id FOR UPDATE", {"id": copy_id}, c)
    assert cp
    if not giu_cho_nguoi_ke_tiep(c, cp["id"], cp["title_id"], cp["campus_id"]):
        db.exec("UPDATE copy SET status = 'AVAILABLE' WHERE id = :id AND status = 'ON_HOLD'", {"id": copy_id}, c)


def xu_ly_het_han_giu() -> int:
    """Job: lượt READY quá hạn lấy sách → EXPIRED."""
    ds = db.many("SELECT id FROM reservation WHERE status = 'READY' AND hold_until < now()")
    for r in ds:
        with db.tx() as c:
            row = db.one("SELECT * FROM reservation WHERE id = :id AND status = 'READY' FOR UPDATE", {"id": r["id"]}, c)
            if not row:
                continue
            db.exec("UPDATE reservation SET status = 'EXPIRED' WHERE id = :id", {"id": r["id"]}, c)
            if row["copy_id"]:
                chuyen_ban_sach_dang_giu(c, row["copy_id"])
    return len(ds)
