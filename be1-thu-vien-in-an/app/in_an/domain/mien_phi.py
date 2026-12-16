"""Tờ in miễn phí hằng tháng (BRD 5.2, chốt 16/12): 3 tờ / tháng dương lịch giờ VN cho mọi bạn đọc,
cả màu và A3, không cộng dồn. Bộ đếm theo cặp (bạn đọc, tháng)."""

from __future__ import annotations

from typing import Any

from sqlalchemy import Connection

from app.core.config import settings
from app.core.db import db
from app.core.thoi_gian import thang_vn


def duoc_huong(user_group: str) -> bool:
    return user_group in settings.FREE_SHEETS_GROUPS


def tuy_chon_hop_le(paper_size: str, color: str) -> bool:
    """Tùy chọn in có thuộc ưu đãi không (FREE_SHEETS_ONLY_A4_BW=false: mọi loại in)."""
    return not settings.FREE_SHEETS_ONLY_A4_BW or (paper_size == "A4" and color == "BW")


def bo_dem(
    user_id: Any, user_group: str, month: str | None = None, c: Connection | None = None, for_update: bool = False
) -> dict[str, Any]:
    """Lấy (tạo nếu chưa có) bộ đếm của tháng; for_update để giữ / nhả an toàn khi gửi lệnh song song."""
    month = month or thang_vn()
    granted = settings.FREE_SHEETS_PER_MONTH if duoc_huong(user_group) else 0
    p = {"u": user_id, "m": month, "g": granted}
    db.exec("INSERT INTO free_quota (user_id, year_month, granted) VALUES (:u, :m, :g) ON CONFLICT DO NOTHING", p, c)
    r = db.one(
        f"SELECT year_month, granted, used, held FROM free_quota WHERE user_id = :u AND year_month = :m "
        f"{'FOR UPDATE' if for_update else ''}",
        p,
        c,
    )
    assert r
    return {**r, "remaining": max(0, r["granted"] - r["used"] - r["held"])}


def giu(c: Connection, user_id: Any, month: str, n: int) -> int:
    return db.exec(
        "UPDATE free_quota SET held = held + :n WHERE user_id = :u AND year_month = :m AND granted - used - held >= :n",
        {"u": user_id, "m": month, "n": n},
        c,
    )


def chot(c: Connection | None, user_id: Any, month: str, held: int, used: int) -> int:
    """Kết thúc lệnh: dùng thật `used`, nhả toàn bộ phần đã giữ."""
    return db.exec(
        "UPDATE free_quota SET held = GREATEST(held - :h, 0), used = used + :us WHERE user_id = :u AND year_month = :m",
        {"u": user_id, "m": month, "h": held, "us": used},
        c,
    )
