"""Quy tắc mượn / trả thuần (không đụng DB) để test dễ. Số liệu lấy từ loan_policy, mặc định theo BRD 4.3,
cấu hình trên web quản trị (UC-41)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.core.thoi_gian import cong_ngay, so_ngay

THONG_DIEP: dict[str, str] = {
    "ACCOUNT_INACTIVE": "Tài khoản đang bị khóa hoặc đã tốt nghiệp",
    "NO_POLICY": "Chưa có chính sách mượn cho nhóm bạn đọc và loại tài liệu này",
    "IN_LIBRARY_USE_ONLY": "Tài liệu chỉ đọc tại chỗ, không mượn về",
    "MAX_ITEMS_REACHED": "Bạn đã mượn đủ số cuốn tối đa",
    "HAS_OVERDUE": "Bạn còn sách quá hạn, cần trả trước khi mượn mới",
    "HAS_UNPAID_FINES": "Bạn còn tiền phạt chưa trả",
    "COPY_NOT_AVAILABLE": "Cuốn sách này đang không sẵn sàng để mượn",
    "WRONG_CAMPUS": "Cuốn sách không thuộc cơ sở bạn đang đứng",
    "RESERVED_FOR_OTHER": "Cuốn sách đang được giữ cho người đặt trước",
}


@dataclass
class DuKienMuon:
    user_status: str
    policy: dict[str, Any] | None
    open_loans: int
    overdue_loans: int
    unpaid_fines: int
    block_on_unpaid_fines: bool
    copy_status: str
    copy_campus_id: str
    campus_id: str
    held_for_user_id: str | None  # bản sách ON_HOLD: người được giữ
    user_id: str


def kiem_tra_muon(d: DuKienMuon) -> list[str]:
    """Danh sách lý do từ chối; rỗng = được mượn."""
    r: list[str] = []
    if d.user_status != "ACTIVE":
        r.append("ACCOUNT_INACTIVE")
    if not d.policy:
        r.append("NO_POLICY")
    elif d.policy["max_items"] <= 0 or d.policy["loan_days"] <= 0:
        r.append("IN_LIBRARY_USE_ONLY")
    elif d.open_loans >= d.policy["max_items"]:
        r.append("MAX_ITEMS_REACHED")
    if d.overdue_loans > 0:
        r.append("HAS_OVERDUE")
    if d.block_on_unpaid_fines and d.unpaid_fines > 0:
        r.append("HAS_UNPAID_FINES")
    if str(d.copy_campus_id) != str(d.campus_id):
        r.append("WRONG_CAMPUS")
    if d.copy_status == "ON_HOLD":
        if str(d.held_for_user_id) != str(d.user_id):
            r.append("RESERVED_FOR_OTHER")
    elif d.copy_status != "AVAILABLE":
        r.append("COPY_NOT_AVAILABLE")
    return r


def han_tra(ngay_muon: str, policy: dict[str, Any]) -> str:
    return cong_ngay(ngay_muon, policy["loan_days"])


def kiem_tra_gia_han(
    *, hom_nay: str, han_tra: str, da_tra: bool, so_lan_gia_han: int, policy: dict[str, Any], co_nguoi_dat_truoc: bool
) -> str | None:
    """BRD 4.3: không gia hạn khi có người đặt trước hoặc đã quá hạn."""
    if da_tra:
        return "ALREADY_RETURNED"
    if hom_nay > han_tra:
        return "OVERDUE"
    if so_lan_gia_han >= policy["max_renewals"]:
        return "MAX_RENEWALS"
    if co_nguoi_dat_truoc:
        return "HAS_RESERVATION"
    return None


def han_moi_khi_gia_han(han_cu: str, policy: dict[str, Any]) -> str:
    """Gia hạn tính từ hạn trả hiện tại."""
    return cong_ngay(han_cu, policy["renew_days"])


def tinh_phat_tre(han_tra: str, ngay_tinh: str, phat_moi_ngay: int) -> dict[str, int]:
    """Phạt trễ hạn = số ngày trễ × mức phạt/ngày (1.000đ/cuốn/ngày mặc định)."""
    n = max(0, so_ngay(han_tra, ngay_tinh))
    return {"so_ngay_tre": n, "so_tien": n * phat_moi_ngay}
