"""Quy tắc hoàn tiền in lỗi (BRD v1.1 mục 8). Hàm thuần.

- Mỗi lệnh hoàn tối đa một lần, số tiền không vượt số đã trừ của lệnh.
- Người đề xuất không được là chủ lệnh (thủ thư không tự hoàn cho mình).
- Phải đối chiếu log lỗi từ agent: không có sự kiện lỗi và lệnh không in thiếu thì cần quản trị duyệt.
- Hạn mức theo bạn đọc trong 30 ngày (3 lần, 100.000đ, đã chốt): vượt thì cần quản trị duyệt.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class DuLieuHoanTien:
    job_status: str
    job_user_id: str | None
    amount_captured: int
    da_hoan: bool
    co_log_loi: bool
    so_tien_de_nghi: int
    nguoi_de_nghi: str
    nguoi_duyet_la_quan_tri: bool
    so_lan_hoan_30_ngay: int
    tong_hoan_30_ngay: int
    han_muc_so_lan: int
    han_muc_so_tien: int


def kiem_tra_hoan_tien(d: DuLieuHoanTien) -> dict[str, Any]:
    reasons: list[str] = []
    if d.job_status not in ("COMPLETED", "PARTIAL"):
        reasons.append("JOB_NOT_FINISHED")
    if d.da_hoan:
        reasons.append("REFUND_ALREADY_DONE")
    if d.so_tien_de_nghi > d.amount_captured:
        reasons.append("REFUND_EXCEEDS_JOB")
    if d.job_user_id and str(d.nguoi_de_nghi) == str(d.job_user_id):
        reasons.append("SELF_REFUND")
    vuot_han_muc = (
        d.so_lan_hoan_30_ngay + 1 > d.han_muc_so_lan or d.tong_hoan_30_ngay + d.so_tien_de_nghi > d.han_muc_so_tien
    )
    can_admin = not d.co_log_loi or vuot_han_muc
    if not d.nguoi_duyet_la_quan_tri:
        if not d.co_log_loi:
            reasons.append("NEEDS_ADMIN_NO_ERROR_LOG")
        if vuot_han_muc:
            reasons.append("NEEDS_ADMIN_READER_LIMIT")
    return {"ok": not reasons, "reasons": reasons, "can_admin": can_admin}


THONG_DIEP_HOAN_TIEN = {
    "JOB_NOT_FINISHED": "Lệnh chưa in xong, chưa hoàn được",
    "REFUND_ALREADY_DONE": "Lệnh này đã được hoàn tiền, mỗi lệnh chỉ hoàn một lần",
    "REFUND_EXCEEDS_JOB": "Số tiền hoàn vượt số tiền đã trừ của lệnh",
    "SELF_REFUND": "Không được tự hoàn tiền cho chính mình",
    "NEEDS_ADMIN_NO_ERROR_LOG": "Không có log lỗi từ máy in cho lệnh này, cần quản trị duyệt",
    "NEEDS_ADMIN_READER_LIMIT": "Bạn đọc đã vượt hạn mức hoàn tiền 30 ngày, cần quản trị duyệt",
}
