"""Ham tinh don gia & bao gia in (TV2 so huu - khop hop dong BE 1)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from app.core.config import settings
from app.core.loi import AppError
from app.core.thoi_gian import bay_gio, cong_phut


def chuan_hoa_thoi_gian(dt: datetime) -> datetime:
    """Dam bao datetime co mui gio (mac dinh UTC) de so sanh an toan."""
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt


def kiem_tra_khoang_hieu_luc(valid_from: datetime, valid_to: datetime | None) -> None:
    """Kiem tra validTo > validFrom khi co validTo (UC-40)."""
    if valid_to is not None and chuan_hoa_thoi_gian(valid_to) <= chuan_hoa_thoi_gian(valid_from):
        raise AppError(
            422,
            "INVALID_TIME_RANGE",
            "Thời điểm kết thúc hiệu lực (validTo) phải lớn hơn thời điểm bắt đầu (validFrom)",
        )


def kiem_tra_trung_quy_tac(rules: list[dict[str, Any]]) -> None:
    """Chan trung to hop (readerGroup, paperSize, color, sides) ngay trong payload."""
    seen: set[tuple[str, str, bool, int]] = set()
    for r in rules:
        key = (str(r["readerGroup"]), str(r["paperSize"]), bool(r["color"]), int(r["sides"]))
        if key in seen:
            raise AppError(
                422,
                "DUPLICATE_PRICE_RULE",
                "Danh sách quy tắc giá có tổ hợp (readerGroup, paperSize, color, sides) bị trùng",
            )
        seen.add(key)


def tinh_don_gia_mac_dinh(*, user_group: str, paper_size: str, color: str, duplex: bool) -> int:
    """Cong thuc mac dinh khop BE 1 (fake.py): A4 den trang 1 mat = 500d."""
    base = 600 if user_group == "LECTURER" else 500
    if paper_size == "A3":
        base *= 2
    if color == "COLOR":
        base *= 4
    if duplex:
        base = int(round(base * 1.5))
    return base


def tao_bao_gia(
    *,
    user_id: str,
    user_group: str,
    paper_size: str,
    color: str,
    duplex: bool,
    paid_sheets: int,
    free_sheets: int = 0,
) -> dict[str, Any]:
    if paid_sheets < 0 or free_sheets < 0:
        raise AppError(422, "INVALID_SHEETS", "So to khong duoc am")

    unit_price = tinh_don_gia_mac_dinh(
        user_group=user_group,
        paper_size=paper_size,
        color=color,
        duplex=duplex,
    )
    billable_sheets = max(0, paid_sheets - free_sheets)
    amount = unit_price * billable_sheets
    expire_minutes = int(getattr(settings, "QUOTE_EXPIRE_MINUTES", settings.PRINT_QUOTE_TTL_MINUTES))
    expires_at = cong_phut(bay_gio(), expire_minutes)
    snap_id = str(uuid.uuid4())

    return {
        "priceSnapshotId": snap_id,
        "snapshotId": snap_id,
        "userId": user_id,
        "unitPrice": unit_price,
        "freeSheets": free_sheets,
        "paidSheets": paid_sheets,
        "billableSheets": billable_sheets,
        "total": amount,
        "amount": amount,
        "expiresAt": expires_at.isoformat(),
    }
