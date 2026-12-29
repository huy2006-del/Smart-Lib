"""Quy tắc kiểm tra hoàn tiền thuần (không phụ thuộc DB, dùng chung cho API & unit test)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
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


def kiem_tra_so_tien_hoan_luy_ke(*, da_thanh_toan: int, da_hoan_truoc_do: int, so_tien_moi: int) -> str | None:
    """Trả về mã lỗi nếu số tiền hoàn mới không hợp lệ hoặc vượt phần còn lại."""
    if so_tien_moi <= 0:
        return "INVALID_REFUND_AMOUNT"
    con_lai = da_thanh_toan - da_hoan_truoc_do
    if so_tien_moi > con_lai:
        return "REFUND_EXCEEDS_PAYMENT"
    return None


def kiem_tra_vuot_han_muc_nhan_su(
    *,
    so_tien_moi: int,
    da_hoan_hom_nay: int,
    han_muc_moi_lan: int | None,
    han_muc_ngay: int | None,
) -> bool:
    """Kiểm tra khoản hoàn mới có vượt hạn mức mỗi lần hoặc hạn mức ngày của nhân sự không."""
    if han_muc_moi_lan is not None and so_tien_moi > han_muc_moi_lan:
        return True
    if han_muc_ngay is not None and (da_hoan_hom_nay + so_tien_moi) > han_muc_ngay:
        return True
    return False


def kiem_tra_hoan_tien(d: DuLieuHoanTien) -> dict[str, Any]:
    reasons: list[str] = []
    if d.so_tien_de_nghi <= 0:
        reasons.append("INVALID_REFUND_AMOUNT")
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
