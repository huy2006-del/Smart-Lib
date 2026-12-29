"""UC-41: chính sách mượn trả theo (nhóm bạn đọc, loại tài liệu), có ngày hiệu lực."""

from __future__ import annotations

from typing import Any

from sqlalchemy.exc import IntegrityError

from app.core.audit import cung_giao_dich, ghi_audit
from app.core.bao_mat import AuthUser
from app.core.db import db
from app.core.loi import AppError, khong_tim_thay


def ds(con_hieu_luc: bool) -> list[dict[str, Any]]:
    return db.many(
        """SELECT * FROM loan_policy
           WHERE (CAST(:h AS boolean) = false OR effective_to IS NULL OR effective_to >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
           ORDER BY user_group, material_type, effective_from DESC""",
        {"h": con_hieu_luc},
    )


@cung_giao_dich
def tao(admin: AuthUser, d: dict[str, Any], ip: str | None) -> dict[str, Any] | None:
    if d.get("effective_to") is not None and str(d["effective_to"]) <= str(d["effective_from"]):
        raise AppError(422, "INVALID_DATE_RANGE", "Ngày kết thúc phải sau ngày bắt đầu")
    try:
        r = db.one(
            """INSERT INTO loan_policy (user_group, material_type, max_items, loan_days, max_renewals, renew_days, fine_per_day,
                 effective_from, effective_to)
               VALUES (:user_group, :material_type, :max_items, :loan_days, :max_renewals, :renew_days, :fine_per_day,
                 CAST(:effective_from AS date), CAST(:effective_to AS date)) RETURNING *""",
            {**d, "effective_to": d.get("effective_to")},
        )
    except IntegrityError as e:
        if getattr(e.orig, "sqlstate", None) == "23P01":
            raise AppError(
                409,
                "POLICY_OVERLAP",
                "Trùng ngày hiệu lực với chính sách khác cùng nhóm và loại tài liệu. Hãy kết thúc chính sách cũ trước.",
            )
        raise
    assert r
    ghi_audit(
        actorId=admin.id, action="LOAN_POLICY_CREATE", targetType="LOAN_POLICY", targetId=str(r["id"]), after=r, ip=ip
    )
    return r


@cung_giao_dich
def ket_thuc(admin: AuthUser, id: str, ngay: str, ip: str | None) -> dict[str, Any] | None:
    before = db.one("SELECT * FROM loan_policy WHERE id = :id", {"id": id})
    if not before:
        raise khong_tim_thay("chính sách")
    if str(ngay) <= str(before["effective_from"]):
        raise AppError(422, "INVALID_DATE_RANGE", "Ngày kết thúc phải sau ngày bắt đầu")
    r = db.one(
        "UPDATE loan_policy SET effective_to = CAST(:d AS date) WHERE id = :id RETURNING *", {"id": id, "d": ngay}
    )
    ghi_audit(
        actorId=admin.id, action="LOAN_POLICY_END", targetType="LOAN_POLICY", targetId=id, before=before, after=r, ip=ip
    )
    return r
