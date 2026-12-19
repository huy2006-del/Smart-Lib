"""Thời gian theo giờ Việt Nam (UTC+7, không có giờ mùa hè). Dùng cho tháng miễn phí, hạn trả, lịch nhắc."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta, timezone

VN = timezone(timedelta(hours=7))


def bay_gio() -> datetime:
    return datetime.now(UTC)


def ngay_vn(d: datetime | None = None) -> str:
    """Ngày theo giờ VN dạng YYYY-MM-DD."""
    return (d or bay_gio()).astimezone(VN).date().isoformat()


def thang_vn(d: datetime | None = None) -> str:
    """Tháng theo giờ VN dạng YYYY-MM (khóa của free_quota)."""
    return ngay_vn(d)[:7]


def cong_ngay(ymd: str, days: int) -> str:
    return (date.fromisoformat(ymd) + timedelta(days=days)).isoformat()


def so_ngay(a: str, b: str) -> int:
    """Số ngày từ a đến b (b - a)."""
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def cong_gio(d: datetime, hours: float) -> datetime:
    return d + timedelta(hours=hours)


def to_ymd(v: object) -> str:
    if isinstance(v, datetime):
        return ngay_vn(v)
    if isinstance(v, date):
        return v.isoformat()
    return str(v)[:10]
