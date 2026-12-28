"""Tra cứu chế độ sự cố đang bật. Không phụ thuộc module khác để mảng in ấn dùng được."""

from __future__ import annotations

from typing import Any

from sqlalchemy import Connection

from app.core.db import db


def dang_bat(campus_id: Any, c: Connection | None = None) -> dict[str, Any] | None:
    """Đợt sự cố đang hiệu lực cho cơ sở (toàn hệ thống hoặc đúng cơ sở), mới nhất trước."""
    return db.one(
        """SELECT * FROM incident_mode
           WHERE ended_at IS NULL AND auto_end_at > now() AND started_at <= now()
             AND (scope = 'ALL' OR campus_id = :c)
           ORDER BY started_at DESC LIMIT 1""",
        {"c": campus_id},
        c,
    )


def da_dung(incident_id: Any, user_id: Any, c: Connection | None = None) -> int:
    """Số tờ người này đã dùng (kể cả đang giữ) trong đợt sự cố."""
    r = db.one(
        "SELECT sheets_used FROM incident_usage WHERE incident_id = :i AND user_id = :u",
        {"i": incident_id, "u": user_id},
        c,
    )
    return int(r["sheets_used"]) if r else 0


def cong_dung(c: Connection | None, incident_id: Any, user_id: Any, sheets: int, original_value: int = 0) -> int:
    return db.exec(
        """INSERT INTO incident_usage (incident_id, user_id, sheets_used, original_value)
           VALUES (:i, :u, GREATEST(:s, 0), GREATEST(:v, 0))
           ON CONFLICT (incident_id, user_id) WHERE user_id IS NOT NULL DO UPDATE
             SET sheets_used = GREATEST(incident_usage.sheets_used + :s, 0),
                 original_value = GREATEST(incident_usage.original_value + :v, 0)""",
        {"i": incident_id, "u": user_id, "s": sheets, "v": original_value},
        c,
    )
