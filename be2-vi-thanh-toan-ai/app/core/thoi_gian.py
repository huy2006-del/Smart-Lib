"""Thời gian theo giờ Việt Nam (UTC+7). Dùng thống nhất cho báo giá, đối soát và JOB-06."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta, timezone

VN = timezone(timedelta(hours=7))


def bay_gio() -> datetime:
    return datetime.now(UTC)


def ngay_vn(d: datetime | None = None) -> str:
    return (d or bay_gio()).astimezone(VN).date().isoformat()


def thang_vn(d: datetime | None = None) -> str:
    return ngay_vn(d)[:7]


def cong_phut(d: datetime, minutes: int) -> datetime:
    return d + timedelta(minutes=minutes)


def cong_ngay(ymd: str, days: int) -> str:
    return (date.fromisoformat(ymd) + timedelta(days=days)).isoformat()
