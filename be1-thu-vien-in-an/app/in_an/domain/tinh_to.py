"""Tính số tờ, chia miễn phí / tính tiền, số tiền trừ thật. Hàm thuần, không đụng DB.
Đơn vị tính là TỜ (đã chốt); in 2 mặt thì 1 tờ = 2 trang."""

from __future__ import annotations

import math
import random
import re
from collections.abc import Callable


def dem_trang_chon(page_range: str | None, page_count: int) -> int:
    """Đếm số trang được chọn từ khoảng dạng "1-3,5,8-10". Rỗng = tất cả."""
    if not page_range or not page_range.strip():
        return page_count
    chosen: set[int] = set()
    for part in page_range.split(","):
        p = part.strip()
        m = re.fullmatch(r"(\d+)(?:\s*-\s*(\d+))?", p)
        if not m:
            raise ValueError(f'Khoảng trang không hợp lệ: "{p}"')
        a = int(m.group(1))
        b = int(m.group(2)) if m.group(2) else a
        if a < 1 or b < a or b > page_count:
            raise ValueError(f'Khoảng trang "{p}" vượt quá {page_count} trang')
        chosen.update(range(a, b + 1))
    return len(chosen)


def tinh_so_to(so_trang: int, so_ban: int, hai_mat: bool) -> int:
    return math.ceil(so_trang / (2 if hai_mat else 1)) * so_ban


def chia_mien_phi(tong_to: int, con_mien_phi: int, duoc_mien_phi: bool) -> dict[str, int]:
    """Chia lệnh ở ranh giới miễn phí (BRD 5.2): dùng hết tờ miễn phí còn lại trước, phần dư tính tiền."""
    free = max(0, min(tong_to, con_mien_phi)) if duoc_mien_phi else 0
    return {"free": free, "paid": tong_to - free}


def tinh_tien_tru(da_in: int, mien_phi_da_giu: int, don_gia: int, tien_da_giu: int) -> dict[str, int]:
    """Trừ thật theo số tờ máy đã in (BRD 5.3). Tờ miễn phí dùng trước. Không vượt số đã giữ."""
    free_used = min(mien_phi_da_giu, da_in)
    paid_printed = da_in - free_used
    return {"free_used": free_used, "paid_printed": paid_printed, "amount": min(paid_printed * don_gia, tien_da_giu)}


CHUYEN: dict[str, list[str]] = {
    "AWAITING_PAYMENT": ["HELD", "EXPIRED", "CANCELLED"],
    "PENDING_HOLD": ["HELD", "HOLD_FAILED"],
    "HOLD_FAILED": ["HELD", "EXPIRED", "CANCELLED"],
    "HELD": ["RELEASED", "EXPIRED", "CANCELLED"],
    "RELEASED": ["PRINTING", "COMPLETED", "PARTIAL"],
    "PRINTING": ["PRINTING", "COMPLETED", "PARTIAL"],
    "COMPLETED": [],
    "PARTIAL": [],
    "EXPIRED": [],
    "CANCELLED": [],
}


def duoc_chuyen(tu: str, den: str) -> bool:
    return den in CHUYEN.get(tu, [])


def sinh_ma_lenh(rand: Callable[[], float] = random.random) -> str:
    """Mã lệnh ngắn dễ đọc tại máy, ví dụ P-24A81 (không dùng 0/O/1/I)."""
    chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    return "P-" + "".join(chars[int(rand() * len(chars))] for _ in range(5))
