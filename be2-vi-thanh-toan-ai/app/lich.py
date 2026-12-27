"""Bộ lập lịch job định kỳ cho BE 2 (APScheduler, giờ VN, dùng pg advisory lock an toàn nhiều worker)."""

from __future__ import annotations

import logging

from apscheduler.schedulers.background import BackgroundScheduler

from app.core.config import settings

log = logging.getLogger("be2.lich")
_sched: BackgroundScheduler | None = None


def bat_lich() -> None:
    global _sched
    if not settings.SCHEDULER_ENABLED or _sched is not None:
        return
    from app.chung import du_lieu_ca_nhan

    s = BackgroundScheduler(timezone="Asia/Ho_Chi_Minh")
    s.add_job(du_lieu_ca_nhan.chay_dinh_ky, "cron", hour=3, minute=0, id="JOB-06-retention")
    s.start()
    _sched = s
    log.info("Đã bật lịch BE 2: %s", [j.id for j in s.get_jobs()])


def tat_lich() -> None:
    global _sched
    if _sched is not None:
        _sched.shutdown(wait=False)
        _sched = None
