"""SQ-09: web quản trị ghi tạm giao dịch quầy khi mất mạng, có mạng lại thì gửi cả lô.

Mỗi giao dịch có client_txn_id duy nhất; gửi lại không ghi hai lần. Xung đột (sách đang có lượt mượn mở khác,
bạn đọc bị khóa...) đưa vào offline_conflict chờ thủ thư xử lý tay.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError

from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.db import db
from app.core.loi import AppError, khong_co_quyen
from app.core.thoi_gian import bay_gio
from app.dinh_danh.data.nguoi_dung_repo import repo as users
from app.thu_vien.domain.muon_tra import YeuCauMuon, muon_trong_tx, tra_trong_tx


def dong_bo(staff: AuthUser, campus_id: str, ds: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    return [_mot_giao_dich(staff, campus_id, g) for g in sorted(ds, key=lambda g: g["occurred_at"])]


def _mot_giao_dich(staff: AuthUser, campus_id: str, g: dict[str, Any]) -> dict[str, Any]:
    txn = g["client_txn_id"]
    if db.one("SELECT 1 FROM offline_txn WHERE client_txn_id = :t", {"t": txn}):
        return {"client_txn_id": txn, "result": "DUPLICATE"}
    try:
        at = datetime.fromisoformat(str(g["occurred_at"]).replace("Z", "+00:00"))
        if at.tzinfo is None:
            raise ValueError
    except ValueError:
        return _xung_dot(staff, campus_id, g, "INVALID_TIME", "Thời điểm giao dịch không hợp lệ")
    if at > bay_gio() + timedelta(minutes=5):
        return _xung_dot(staff, campus_id, g, "INVALID_TIME", "Thời điểm giao dịch không hợp lệ")
    try:
        with db.tx() as c:
            if g["type"] == "BORROW":
                reader = users.theo_ma_so_hoac_the(g["reader"]) if g.get("reader") else None
                if not reader:
                    raise AppError(404, "READER_NOT_FOUND", "Không tìm thấy bạn đọc")
                if reader.status != "ACTIVE":
                    raise AppError(422, "ACCOUNT_INACTIVE", "Bạn đọc đang bị khóa")
                k = muon_trong_tx(
                    c,
                    YeuCauMuon(
                        user_id=str(reader.id),
                        barcode=g["barcode"],
                        campus_id=campus_id,
                        channel="COUNTER_OFFLINE",
                        handled_by=staff.id,
                        client_txn_id=txn,
                        at=at,
                        bo_qua_dieu_kien=True,  # quầy đã giao sách, chỉ chặn khi xung đột dữ liệu
                    ),
                )
                r: dict[str, Any] = {"client_txn_id": txn, "result": "APPLIED", "loan_id": str(k["loan"]["id"])}
            else:
                k = tra_trong_tx(c, barcode=g["barcode"], campus_id=campus_id, at=at)
                r = {
                    "client_txn_id": txn,
                    "result": "APPLIED",
                    "loan_id": str(k["loan_id"]),
                    "fine_amount": k["fine_amount"],
                }
            db.exec(
                """INSERT INTO offline_txn (client_txn_id, campus_id, txn_type, result, detail)
                   VALUES (:t, :c, :ty, 'APPLIED', CAST(:d AS jsonb))""",
                {"t": txn, "c": campus_id, "ty": g["type"], "d": json.dumps(r)},
                c,
            )
            return r
    except AppError as e:
        return _xung_dot(staff, campus_id, g, e.code, e.message)
    except IntegrityError as e:
        if getattr(e.orig, "sqlstate", None) == "23505":
            return _xung_dot(staff, campus_id, g, "COPY_ON_LOAN", "Sách đang có lượt mượn mở khác")
        raise


def _xung_dot(staff: AuthUser, campus_id: str, g: dict[str, Any], reason: str, message: str) -> dict[str, Any]:
    p = {
        "t": g["client_txn_id"],
        "c": campus_id,
        "ty": g["type"],
        "s": staff.id,
        "r": reason,
        "pl": json.dumps(g, default=str),
        "d": json.dumps({"reason": reason, "message": message}),
    }
    with db.tx() as c:
        db.exec(
            """INSERT INTO offline_conflict (client_txn_id, campus_id, payload, reason, submitted_by)
                   VALUES (:t, :c, CAST(:pl AS jsonb), :r, :s) ON CONFLICT DO NOTHING""",
            p,
            c,
        )
        db.exec(
            """INSERT INTO offline_txn (client_txn_id, campus_id, txn_type, result, detail)
                   VALUES (:t, :c, :ty, 'CONFLICT', CAST(:d AS jsonb)) ON CONFLICT DO NOTHING""",
            p,
            c,
        )
    return {"client_txn_id": g["client_txn_id"], "result": "CONFLICT", "reason": reason, "message": message}


def ds_xung_dot(staff: AuthUser, campus_id: str) -> list[dict[str, Any]]:
    if not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    return db.many(
        "SELECT * FROM offline_conflict WHERE campus_id = :c AND resolved_at IS NULL ORDER BY created_at",
        {"c": campus_id},
    )


def giai_quyet(staff: AuthUser, id: str, ghi_chu: str) -> dict[str, Any] | None:
    r = db.one("SELECT * FROM offline_conflict WHERE id = :id", {"id": id})
    if not r or not co_quyen_co_so(staff, r["campus_id"]):
        raise AppError(404, "NOT_FOUND", "Không tìm thấy xung đột")
    if r["resolved_at"] is not None:
        raise AppError(409, "CONFLICT_ALREADY_RESOLVED", "Xung đột đã được xử lý trước đó")
    out = db.one(
        "UPDATE offline_conflict SET resolved_at = now(), resolved_by = :s, resolution = :n "
        "WHERE id = :id AND resolved_at IS NULL RETURNING *",
        {"id": id, "s": staff.id, "n": ghi_chu},
    )
    if not out:
        raise AppError(409, "CONFLICT_ALREADY_RESOLVED", "Xung đột đã được xử lý trước đó")
    return out
