"""Cổng tích hợp phần mềm thư viện hiện có của trường (BRD v1.1 mục 4: tích hợp, không thay thế).

Khi tích hợp, phần mềm thư viện là nguồn đúng cho danh mục, lượt mượn, hạn trả và phí phạt.
BE 1 giữ bản sao để app tra cứu nhanh, nhắc hạn, thống kê và trợ lý AI.
Chọn qua ILS_MODE: NONE (BE 1 tự quản), SIP2, REST, CUSTOM (phần mềm riêng của trường).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass
class KetQuaLuuThong:
    ok: bool
    due_date: str | None = None  # YYYY-MM-DD theo phần mềm thư viện
    title_name: str | None = None
    message: str | None = None  # thông báo của phần mềm, hiện cho người dùng khi bị từ chối
    external_ref: str | None = None  # mã giao dịch bên phần mềm thư viện


@dataclass
class ThongTinBanDocNgoai:
    valid: bool
    blocked: bool  # bị chặn mượn ở phần mềm thư viện
    fee_amount: int  # tổng phí còn nợ (VND)
    message: str | None = None


@dataclass
class ThongTinBanSachNgoai:
    found: bool
    title_name: str | None = None
    circulation_status: str | None = None  # mã SIP2: 03 = có sẵn, 04 = đang mượn...
    due_date: str | None = None


class ThuVienNgoaiLoi(Exception):
    """Lỗi kỹ thuật khi gọi phần mềm thư viện. BE 1 trả 503 ILS_UNAVAILABLE."""


class ThuVienNgoai(Protocol):
    mode: str

    def muon(self, patron_id: str, barcode: str) -> KetQuaLuuThong: ...
    def tra(self, barcode: str) -> KetQuaLuuThong: ...
    def gia_han(self, patron_id: str, barcode: str) -> KetQuaLuuThong: ...
    def ban_sach(self, barcode: str) -> ThongTinBanSachNgoai: ...
    def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai: ...
    def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
        """Ghi nhận đã thu phí qua app (SIP2 Fee Paid) để phần mềm thư viện trừ nợ."""
        ...


class KhongTichHop:
    """ILS_MODE=NONE: không tích hợp, mọi lời gọi là lỗi lập trình."""

    mode = "NONE"

    def _loi(self, *_: object) -> None:
        raise ThuVienNgoaiLoi("Chưa bật tích hợp phần mềm thư viện (ILS_MODE=NONE)")

    muon = tra = gia_han = ban_sach = ban_doc = ghi_nhan_tra_phi = _loi  # type: ignore[assignment]
