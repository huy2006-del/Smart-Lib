"""SQ-11: nhắc hạn 3 ngày, 1 ngày, báo quá hạn; cập nhật phạt theo ngày. Chạy 07:00 giờ VN."""

from __future__ import annotations

import logging

from app.chung.phu_thuoc import ctx
from app.chung.thong_bao import ThongBaoDay
from app.core.config import settings
from app.core.db import db
from app.core.thoi_gian import cong_ngay, ngay_vn, to_ymd
from app.thu_vien.data.tich_hop import thu_vien_ngoai
from app.thu_vien.domain import dat_truoc
from app.thu_vien.domain.quy_tac_muon import tinh_phat_tre

log = logging.getLogger("nhac_han")


def hang_ngay() -> None:
    if not settings.SCHEDULER_ENABLED:
        return

    def chay_log() -> None:
        r = chay()
        log.info("Đã gửi %s nhắc hạn, cập nhật %s khoản phạt", r["sent"], r["fines_updated"])

    db.with_job_lock("nhac-han", chay_log)


def het_han_giu() -> None:
    if settings.SCHEDULER_ENABLED:
        db.with_job_lock("het-han-giu-sach", dat_truoc.xu_ly_het_han_giu)


def chay(hom_nay: str | None = None) -> dict[str, int]:
    """Tách khỏi lịch để test gọi trực tiếp với ngày giả định."""
    hom_nay = hom_nay or ngay_vn()
    sent = 0
    for kind, ngay, title in (
        ("DUE_3D", cong_ngay(hom_nay, 3), "Bạn có sách đến hạn trả sau 3 ngày"),
        ("DUE_1D", cong_ngay(hom_nay, 1), "Bạn có sách đến hạn trả vào ngày mai"),
    ):
        for lo in db.many(
            "SELECT id, user_id FROM loan WHERE returned_at IS NULL AND due_date = CAST(:d AS date)", {"d": ngay}
        ):
            sent += _gui(lo["user_id"], kind, lo["id"], title, "Mở app để xem hoặc gia hạn")
    qua_han = db.many(
        """SELECT l.id, l.user_id, l.due_date, p.fine_per_day FROM loan l JOIN loan_policy p ON p.id = l.policy_id
           WHERE l.returned_at IS NULL AND l.due_date < CAST(:d AS date)""",
        {"d": hom_nay},
    )
    fines = 0
    dung_ils = thu_vien_ngoai().mode != "NONE"
    for lo in qua_han:
        sent += _gui(
            lo["user_id"],
            "OVERDUE",
            lo["id"],
            "Bạn có sách đã quá hạn trả",
            "Vui lòng trả sách sớm để tránh phát sinh thêm phí",
        )
        # Khi tích hợp phần mềm thư viện, phí phạt đồng bộ dạng ILS_BALANCE, không tạo song song OVERDUE
        if not dung_ils:
            tien = tinh_phat_tre(to_ymd(lo["due_date"]), hom_nay, lo["fine_per_day"])["so_tien"]
            with db.tx() as c:
                from app.thu_vien.data.thu_vien_repo import ghi_phat_tre

                fines += ghi_phat_tre(c, lo["id"], lo["user_id"], tien)
    return {"sent": sent, "fines_updated": fines}


def _gui(user_id: object, kind: str, ref_id: object, title: str, body: str) -> int:
    """Nội dung chung, không ghi tên sách (BRD 10.1). Chỉ ghi notification_log sau khi gửi thành công."""
    params = {"u": user_id, "k": kind, "r": str(ref_id)}
    if db.one("SELECT 1 FROM notification_log WHERE user_id = :u AND kind = :k AND ref_id = :r", params):
        return 0
    try:
        ctx.thong_bao.gui(ThongBaoDay(str(user_id), kind, title, body, {"loan_id": str(ref_id)}))
    except Exception as e:  # noqa: BLE001
        log.warning("Gửi thông báo %s cho %s thất bại (sẽ thử lại): %s", kind, user_id, e)
        return 0
    db.exec(
        "INSERT INTO notification_log (user_id, kind, ref_id) VALUES (:u, :k, :r) ON CONFLICT DO NOTHING",
        params,
    )
    return 1
