"""Bộ lập lịch job định kỳ (giờ Việt Nam). Mỗi job tự lấy pg advisory lock nên chạy nhiều bản sao vẫn an toàn."""

import logging

from apscheduler.schedulers.background import BackgroundScheduler

from app.core.config import settings
from app.core.db import db

log = logging.getLogger("lich")
_sched: BackgroundScheduler | None = None


def bat_lich() -> None:
    global _sched
    if not settings.SCHEDULER_ENABLED or _sched:
        return
    from app.dinh_danh.domain import du_lieu_ca_nhan

    s = BackgroundScheduler(timezone="Asia/Ho_Chi_Minh")
    s.add_job(du_lieu_ca_nhan.chay_dinh_ky, "cron", hour=2, minute=30, id="thoi-han-luu")
    for job in _jobs_khac():
        s.add_job(**job)
    s.start()
    _sched = s
    log.info("Đã bật lịch: %s", [j.id for j in s.get_jobs()])


def _jobs_khac() -> list[dict]:
    from app.core.audit import gui_bu
    from app.dinh_danh.domain.du_lieu_ca_nhan import gui_an_danh
    from app.dinh_danh.domain.xac_thuc import job_05
    from app.in_an.domain import hoan_tien, lenh_in, tep_in
    from app.may_in_su_co.domain import su_co
    from app.thu_vien.domain import nhac_han, phat

    def het_han_lenh_in() -> None:
        def chay() -> None:
            n = lenh_in.xu_ly_het_han()
            if n:
                log.info("Đã hủy %s lệnh in quá hạn", n)
            lenh_in.quyet_toan_ton()
            hoan_tien.chuyen_tien_ton()

        db.with_job_lock("het-han-lenh-in", chay)

    def don_file_in() -> None:
        def chay() -> None:
            tep_in.xu_ly_ton()
            tep_in.don_dep()

        db.with_job_lock("don-file-in", chay)

    return [
        {"func": gui_an_danh, "trigger": "interval", "seconds": 30, "id": "anonymize-outbox"},
        {"func": gui_bu, "trigger": "interval", "seconds": 30, "id": "audit-outbox"},
        {"func": job_05, "trigger": "interval", "minutes": settings.GOOGLE_SYNC_INTERVAL_MINUTES, "id": "JOB-05"},
        {"func": nhac_han.hang_ngay, "trigger": "cron", "hour": 7, "minute": 0, "id": "nhac-han"},
        {"func": nhac_han.het_han_giu, "trigger": "cron", "minute": "*/15", "id": "het-han-giu-sach"},
        {"func": phat.gui_lai_phi, "trigger": "cron", "minute": "*/10", "id": "bao-phi-ils"},
        {"func": het_han_lenh_in, "trigger": "cron", "minute": "*/5", "id": "het-han-lenh-in"},
        {"func": don_file_in, "trigger": "cron", "minute": "*", "id": "don-file-in"},
        {"func": su_co.tu_het_han, "trigger": "cron", "minute": "*", "id": "su-co-tu-het-han"},
    ]


def tat_lich() -> None:
    global _sched
    if _sched:
        _sched.shutdown(wait=False)
        _sched = None
