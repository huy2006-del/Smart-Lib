"""Hàm thuần tính giá in & tra cứu quy tắc bảng giá hiện hành (TV2 mở rộng CRUD bảng giá UC-40)."""

from __future__ import annotations

from typing import Any

from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError
from app.core.thoi_gian import bay_gio, cong_phut


def tinh_don_gia_mac_dinh(*, user_group: str, paper_size: str, color: str, duplex: bool) -> int:
    """Công thức mặc định khớp BE 1 (fake.py): A4 ĐT 500đ, màu 2.000đ, A3 x2, 2 mặt x1.5, ngoài SV x1.2."""
    unit = 2000 if color == "COLOR" else 500
    if paper_size == "A3":
        unit *= 2
    if duplex:
        unit = round(unit * 1.5)
    if user_group != "STUDENT":
        unit = round(unit * 1.2)
    return unit


def tao_bao_gia(
    *,
    user_id: str,
    user_group: str,
    paper_size: str,
    color: str,
    duplex: bool,
    paid_sheets: int,
) -> dict[str, Any]:
    """UC-12: Tra `price_rule` đang có hiệu lực và lưu `price_snapshot` (khớp hợp đồng BE 1 `http.py`)."""
    is_color = color == "COLOR"
    sides = 2 if duplex else 1
    rule = db.one(
        """SELECT r.id::text AS id, r.unit_price
           FROM price_rule r
           JOIN price_table t ON t.id = r.table_id
           WHERE t.valid_from <= now()
             AND (t.valid_to IS NULL OR t.valid_to > now())
             AND r.reader_group = :grp
             AND r.paper_size = :sz
             AND r.color = :col
             AND r.sides = :sides
           ORDER BY t.valid_from DESC
           LIMIT 1""",
        {"grp": user_group, "sz": paper_size, "col": is_color, "sides": sides},
    )
    if not rule:
        raise AppError(404, "PRICE_RULE_NOT_FOUND", "Chưa cấu hình đơn giá cho cấu hình in này")

    unit_price = int(rule["unit_price"])
    total = unit_price * paid_sheets
    expires_at = cong_phut(bay_gio(), settings.PRINT_QUOTE_TTL_MINUTES)

    snap = db.one(
        """INSERT INTO price_snapshot (rule_id, user_id, amount, billable_sheets, expires_at)
           VALUES (CAST(:rid AS uuid), CAST(:uid AS uuid), :amt, :sheets, :exp)
           RETURNING id::text AS id""",
        {
            "rid": rule["id"],
            "uid": user_id,
            "amt": total,
            "sheets": paid_sheets,
            "exp": expires_at,
        },
    )
    assert snap is not None
    return {
        "priceSnapshotId": snap["id"],
        "unitPrice": unit_price,
        "total": total,
    }
