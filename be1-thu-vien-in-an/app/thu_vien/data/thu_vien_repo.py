"""Truy vấn cần khóa dòng của phần thư viện (FOR UPDATE chống hai người mượn cùng lúc)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import Connection

from app.core.db import db

_POLICY_COLS = "id, max_items, loan_days, max_renewals, renew_days, fine_per_day"


def khoa_ban_sach(c: Connection, barcode: str) -> dict[str, Any] | None:
    return db.one(
        """SELECT c.*, t.material_type, t.name AS title_name FROM copy c JOIN title t ON t.id = c.title_id
           WHERE c.barcode = :b FOR UPDATE OF c""",
        {"b": barcode},
        c,
    )


def chinh_sach(c: Connection, group: str, material_type: str, ngay: str) -> dict[str, Any] | None:
    return db.one(
        f"""SELECT {_POLICY_COLS} FROM loan_policy
            WHERE user_group = :g AND material_type = :m AND effective_from <= CAST(:n AS date)
              AND (effective_to IS NULL OR effective_to >= CAST(:n AS date))""",
        {"g": group, "m": material_type, "n": ngay},
        c,
    )


def chinh_sach_theo_id(c: Connection, id: Any) -> dict[str, Any] | None:
    return db.one(f"SELECT {_POLICY_COLS} FROM loan_policy WHERE id = :id", {"id": id}, c)


def tinh_trang_ban_doc(c: Connection, user_id: Any, hom_nay: str) -> dict[str, int]:
    """Số sách đang mượn, số sách quá hạn, số phạt chưa trả."""
    r = db.one(
        """SELECT (SELECT count(*) FROM loan WHERE user_id = :u AND returned_at IS NULL) AS open,
                  (SELECT count(*) FROM loan WHERE user_id = :u AND returned_at IS NULL AND due_date < CAST(:d AS date)) AS overdue,
                  (SELECT count(*) FROM fine WHERE user_id = :u AND status = 'UNPAID') AS unpaid""",
        {"u": user_id, "d": hom_nay},
        c,
    )
    assert r
    return r


def dat_truoc_dang_giu(c: Connection, copy_id: Any) -> dict[str, Any] | None:
    return db.one("SELECT id, user_id FROM reservation WHERE copy_id = :c AND status = 'READY'", {"c": copy_id}, c)


def loan_mo_theo_ban_sach(c: Connection, copy_id: Any) -> dict[str, Any] | None:
    return db.one("SELECT * FROM loan WHERE copy_id = :c AND returned_at IS NULL FOR UPDATE", {"c": copy_id}, c)


def loan_theo_id(c: Connection, id: Any, for_update: bool = False) -> dict[str, Any] | None:
    return db.one(f"SELECT * FROM loan WHERE id = :id {'FOR UPDATE' if for_update else ''}", {"id": id}, c)


def tao_loan(
    c: Connection,
    *,
    copy_id: Any,
    user_id: Any,
    policy_id: Any,
    campus_id: Any,
    due_date: str,
    channel: str,
    client_txn_id: str | None = None,
    handled_by: str | None = None,
    borrowed_at: datetime | None = None,
    external_ref: str | None = None,
) -> dict[str, Any]:
    r = db.one(
        """INSERT INTO loan (copy_id, user_id, policy_id, borrow_campus_id, due_date, channel, client_txn_id, handled_by, borrowed_at, external_ref)
           VALUES (:cp, :u, :p, :c, CAST(:d AS date), :ch, :t, :h, COALESCE(:at, now()), :ext) RETURNING *""",
        {
            "cp": copy_id,
            "u": user_id,
            "p": policy_id,
            "c": campus_id,
            "d": due_date,
            "ch": channel,
            "t": client_txn_id,
            "h": handled_by,
            "at": borrowed_at,
            "ext": external_ref,
        },
        c,
    )
    assert r
    return r


def dat_trang_thai_ban_sach(c: Connection, copy_id: Any, status: str) -> int:
    return db.exec("UPDATE copy SET status = :s WHERE id = :id", {"id": copy_id, "s": status}, c)


def ghi_phat_tre(c: Connection, loan_id: Any, user_id: Any, amount: int) -> int:
    """Một bản ghi OVERDUE cho mỗi loan, chỉ sửa khi còn UNPAID."""
    return db.exec(
        """INSERT INTO fine (loan_id, user_id, fine_type, amount) VALUES (:l, :u, 'OVERDUE', :a)
           ON CONFLICT (loan_id) WHERE fine_type = 'OVERDUE'
           DO UPDATE SET amount = EXCLUDED.amount, updated_at = now() WHERE fine.status = 'UNPAID' AND fine.amount <> EXCLUDED.amount""",
        {"l": loan_id, "u": user_id, "a": amount},
        c,
    )


def loan_cua_toi(user_id: Any, chi_dang_muon: bool, due_within_days: int | None) -> list[dict[str, Any]]:
    return db.many(
        """SELECT l.id, l.due_date, l.borrowed_at, l.returned_at, l.renew_count, l.channel,
                  c.barcode, c.campus_id, t.id AS title_id, t.name AS title_name, t.authors,
                  p.max_renewals, (l.returned_at IS NULL AND l.due_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS overdue
           FROM loan l JOIN copy c ON c.id = l.copy_id JOIN title t ON t.id = c.title_id JOIN loan_policy p ON p.id = l.policy_id
           WHERE l.user_id = :u
             AND (CAST(:only AS boolean) = false OR l.returned_at IS NULL)
             AND (CAST(:w AS int) IS NULL OR (l.returned_at IS NULL
                  AND l.due_date <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + CAST(:w AS int)))
           ORDER BY l.returned_at NULLS FIRST, l.due_date""",
        {"u": user_id, "only": chi_dang_muon, "w": due_within_days},
    )
