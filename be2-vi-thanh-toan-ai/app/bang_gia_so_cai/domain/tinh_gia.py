"""Ham tinh don gia & bao gia in (TV2 so huu - khop hop dong BE 1)."""

from __future__ import annotations

import uuid
from typing import Any

from app.core.config import settings
from app.core.loi import AppError
from app.core.thoi_gian import bay_gio, cong_phut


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
    expire_minutes = int(getattr(settings, "QUOTE_EXPIRE_MINUTES", 15))
    expires_at = cong_phut(bay_gio(), expire_minutes)

    return {
        "snapshotId": str(uuid.uuid4()),
        "userId": user_id,
        "unitPrice": unit_price,
        "freeSheets": free_sheets,
        "paidSheets": paid_sheets,
        "billableSheets": billable_sheets,
        "amount": amount,
        "expiresAt": expires_at.isoformat(),
    }
