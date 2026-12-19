"""Báo cáo thư viện (BRD 11, phần BE 1). Doanh thu và đối soát tiền thuộc BE 2."""

from __future__ import annotations

from typing import Any

from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.db import db
from app.core.loi import khong_co_quyen

_NGAY = "(%s AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN CAST(:tu AS date) AND CAST(:den AS date)"


def thu_vien(staff: AuthUser, tu: str, den: str, campus_id: str | None) -> dict[str, Any]:
    if (not co_quyen_co_so(staff, campus_id)) if campus_id else staff.role != "ADMIN":
        raise khong_co_quyen("Thủ thư chỉ xem báo cáo cơ sở mình")
    p = {"tu": tu, "den": den, "cp": campus_id}
    cs = "(CAST(:cp AS uuid) IS NULL OR {col} = CAST(:cp AS uuid))"
    tong = db.one(
        f"""SELECT count(*) FILTER (WHERE {_NGAY % "borrowed_at"}) AS loans,
                   count(*) FILTER (WHERE {_NGAY % "returned_at"}) AS returns,
                   count(*) FILTER (WHERE channel = 'APP_SELF' AND {_NGAY % "borrowed_at"}) AS app_loans,
                   count(*) FILTER (WHERE returned_at IS NULL AND due_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS overdue_now
            FROM loan WHERE {cs.format(col="borrow_campus_id")}""",
        p,
    )
    assert tong
    theo_ngay = db.many(
        f"""SELECT (borrowed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS date, count(*) AS loans
            FROM loan WHERE {_NGAY % "borrowed_at"} AND {cs.format(col="borrow_campus_id")}
            GROUP BY 1 ORDER BY 1""",
        p,
    )
    top = db.many(
        f"""SELECT t.id, t.name, count(*) AS loans FROM loan l JOIN copy c ON c.id = l.copy_id JOIN title t ON t.id = c.title_id
            WHERE {_NGAY % "l.borrowed_at"} AND {cs.format(col="l.borrow_campus_id")}
            GROUP BY t.id ORDER BY loans DESC LIMIT 10""",
        p,
    )
    phat = db.one(
        f"""SELECT coalesce(sum(amount) FILTER (WHERE f.status = 'UNPAID'),0) AS unpaid,
                   coalesce(sum(amount) FILTER (WHERE f.status = 'PAID'),0) AS paid,
                   coalesce(sum(amount) FILTER (WHERE f.status = 'WAIVED'),0) AS waived
            FROM fine f LEFT JOIN loan l ON l.id = f.loan_id
            WHERE {_NGAY % "f.created_at"} AND {cs.format(col="l.borrow_campus_id")}""",
        p,
    )
    app_rate = round(tong["app_loans"] / tong["loans"] * 1000) / 10 if tong["loans"] else 0
    return {
        "from": tu,
        "to": den,
        "campus_id": campus_id,
        **tong,
        "app_loan_rate_pct": app_rate,
        "daily": theo_ngay,
        "top_titles": top,
        "fines": phat,
    }
