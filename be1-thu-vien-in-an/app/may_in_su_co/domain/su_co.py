"""Chế độ in miễn phí khi sự cố, bản rút gọn cho pilot (BRD mục 9; UC-37, 45).

Quản trị bật từ web khi cổng thanh toán/BE 2 lỗi; tự hết hạn sau INCIDENT_DEFAULT_HOURS (đã chốt: 1 giờ).
Công tắc cục bộ tại máy in và in khi server trung tâm sập (UC-50, SQ-08) dời sang bản 1.5.
Giao dịch "miễn phí do sự cố" giá trị 0, vẫn lưu số tờ và giá gốc để báo cáo thất thu.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi.encoders import jsonable_encoder

from app.chung.phu_thuoc import ctx
from app.chung.thong_bao import ThongBaoDay
from app.core.audit import cung_giao_dich, ghi_audit
from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_co_quyen, khong_tim_thay
from app.may_in_su_co.data import su_co_repo

log = logging.getLogger("su_co")


@cung_giao_dich
def bat_dau(
    admin: AuthUser,
    scope: str,
    reason: str,
    campus_id: str | None = None,
    per_user_sheet_limit: int | None = None,
    duration_hours: float | None = None,
    ip: str | None = None,
) -> dict[str, Any]:
    if scope == "CAMPUS" and not campus_id:
        raise AppError(422, "CAMPUS_REQUIRED", "Chọn cơ sở khi bật theo cơ sở")
    dang = db.one(
        """SELECT id FROM incident_mode WHERE ended_at IS NULL AND auto_end_at > now()
             AND (scope = 'ALL' OR (CAST(:c AS uuid) IS NOT NULL AND campus_id = CAST(:c AS uuid)) OR :s = 'ALL')""",
        {"c": campus_id, "s": scope},
    )
    if dang:
        raise AppError(409, "INCIDENT_ALREADY_ACTIVE", "Đang có đợt sự cố bật cho phạm vi này")
    gio = min(duration_hours if duration_hours is not None else settings.INCIDENT_DEFAULT_HOURS, 24)
    r = db.one(
        """INSERT INTO incident_mode (scope, campus_id, source, activated_by, reason, per_user_sheet_limit, started_at, auto_end_at)
           VALUES (:s, :c, 'WEB', :a, :r, :lim, now(), now() + make_interval(secs => :giay)) RETURNING *""",
        {
            "s": scope,
            "c": None if scope == "ALL" else campus_id,
            "a": admin.id,
            "r": reason,
            "lim": per_user_sheet_limit or settings.INCIDENT_DEFAULT_SHEET_LIMIT,
            "giay": gio * 3600,
        },
    )
    assert r
    ghi_audit(
        actorId=admin.id,
        action="INCIDENT_ON",
        targetType="INCIDENT",
        targetId=str(r["id"]),
        after=jsonable_encoder(r),
        ip=ip,
    )
    _bao_thu_thu(r, "Chế độ in miễn phí do sự cố đang BẬT")
    return r


@cung_giao_dich
def ket_thuc(admin: AuthUser, id: str, ip: str | None = None) -> dict[str, Any]:
    r = db.one(
        "UPDATE incident_mode SET ended_at = now(), ended_by = :a WHERE id = :id AND ended_at IS NULL RETURNING *",
        {"id": id, "a": admin.id},
    )
    if not r:
        raise AppError(409, "INCIDENT_NOT_ACTIVE", "Đợt sự cố đã kết thúc hoặc không tồn tại")
    ghi_audit(
        actorId=admin.id, action="INCIDENT_OFF", targetType="INCIDENT", targetId=id, after=jsonable_encoder(r), ip=ip
    )
    _bao_thu_thu(r, "Chế độ in miễn phí do sự cố đã TẮT")
    return r


def dang_bat(campus_id: str) -> dict[str, Any] | None:
    """Cho app hiển thị banner."""
    return su_co_repo.dang_bat(campus_id)


def ds(staff: AuthUser, campus_id: str | None = None) -> list[dict[str, Any]]:
    if campus_id and not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    rows = db.many(
        """SELECT i.*, (SELECT coalesce(sum(sheets_used),0) FROM incident_usage u WHERE u.incident_id = i.id) AS sheets_used,
                  (SELECT coalesce(sum(original_value),0) FROM incident_usage u WHERE u.incident_id = i.id) AS lost_revenue
           FROM incident_mode i WHERE (CAST(:c AS uuid) IS NULL OR i.scope = 'ALL' OR i.campus_id = CAST(:c AS uuid))
           ORDER BY i.started_at DESC LIMIT 100""",
        {"c": campus_id},
    )
    if staff.role != "LIBRARIAN":
        return rows
    ket_qua = []
    for i in rows:
        if i["scope"] == "ALL":
            # Đợt toàn hệ thống: thủ thư chỉ thấy số liệu của cơ sở mình
            t = _tong_theo_co_so(i["id"], staff.campus_ids)
            ket_qua.append({**i, "sheets_used": t["sheets"], "lost_revenue": t["original_value"]})
        elif co_quyen_co_so(staff, i["campus_id"]):
            ket_qua.append(i)
    return ket_qua


def _tong_theo_co_so(incident_id: Any, campus_ids: list[str]) -> dict[str, Any]:
    r = db.one(
        """SELECT count(*) AS prints, coalesce(sum(p.sheets),0) AS sheets,
                  coalesce(sum(p.original_value),0) AS original_value, count(DISTINCT p.user_id) AS users
           FROM incident_print p JOIN print_job j ON j.id = p.print_job_id
           WHERE p.incident_id = :id AND j.campus_id = ANY(CAST(:cs AS uuid[]))""",
        {"id": incident_id, "cs": list(campus_ids)},
    )
    assert r
    return r


def bao_cao(staff: AuthUser, id: str) -> dict[str, Any]:
    """Báo cáo thất thu của một đợt."""
    i = db.one("SELECT * FROM incident_mode WHERE id = :id", {"id": id})
    if not i:
        raise khong_tim_thay("đợt sự cố")
    if i["campus_id"] and not co_quyen_co_so(staff, i["campus_id"]):
        raise khong_co_quyen()
    if staff.role == "LIBRARIAN" and i["scope"] == "ALL":
        theo_nguoi_cs = db.many(
            """SELECT p.user_id, a.student_code, sum(p.sheets) AS sheets_used,
                      sum(p.original_value) AS original_value
               FROM incident_print p JOIN print_job j ON j.id = p.print_job_id
               LEFT JOIN app_user a ON a.id = p.user_id
               WHERE p.incident_id = :id AND j.campus_id = ANY(CAST(:cs AS uuid[]))
               GROUP BY p.user_id, a.student_code ORDER BY sum(p.sheets) DESC""",
            {"id": id, "cs": list(staff.campus_ids)},
        )
        return {"incident": i, "totals": _tong_theo_co_so(id, staff.campus_ids), "by_user": theo_nguoi_cs}
    tong = db.one(
        """SELECT count(*) AS prints, coalesce(sum(sheets),0) AS sheets, coalesce(sum(original_value),0) AS original_value,
                            count(DISTINCT user_id) AS users FROM incident_print WHERE incident_id = :id""",
        {"id": id},
    )
    theo_nguoi = db.many(
        """SELECT u.user_id, a.student_code, u.sheets_used, u.original_value
                            FROM incident_usage u LEFT JOIN app_user a ON a.id = u.user_id
                            WHERE u.incident_id = :id ORDER BY u.sheets_used DESC""",
        {"id": id},
    )
    return {"incident": i, "totals": tong, "by_user": theo_nguoi}


def tu_het_han() -> None:
    """Tự hết hạn: chốt ended_at = auto_end_at cho đợt quá giờ."""

    def chay() -> None:
        for r in db.many(
            "UPDATE incident_mode SET ended_at = auto_end_at WHERE ended_at IS NULL AND auto_end_at <= now() "
            "RETURNING *"
        ):
            _bao_thu_thu(r, "Chế độ sự cố đã tự hết hạn")

    db.with_job_lock("su-co-tu-het-han", chay)


def _bao_thu_thu(i: dict[str, Any], title: str) -> None:
    ds_nv = db.many(
        """SELECT DISTINCT s.user_id FROM staff_account s LEFT JOIN staff_campus_scope sc ON sc.user_id = s.user_id
           WHERE s.role = 'ADMIN' OR (CAST(:c AS uuid) IS NULL AND s.role = 'LIBRARIAN') OR sc.campus_id = CAST(:c AS uuid)""",
        {"c": i["campus_id"]},
    )
    for s in ds_nv:
        try:
            ctx.thong_bao.gui(
                ThongBaoDay(
                    user_id=str(s["user_id"]),
                    kind="INCIDENT",
                    title=title,
                    body=i["reason"],
                    data={"incident_id": str(i["id"])},
                )
            )
        except Exception as e:  # noqa: BLE001
            log.warning("Gửi thông báo sự cố %s cho %s lỗi: %s", i["id"], s["user_id"], e)
