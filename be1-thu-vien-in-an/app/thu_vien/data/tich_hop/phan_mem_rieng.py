"""CHỖ ĐỂ TÍCH HỢP PHẦN MỀM THƯ VIỆN RIÊNG CỦA TRƯỜNG (ILS_MODE=CUSTOM).

Trường dùng phần mềm tự viết, chưa rõ giao thức (chốt 16/12/2026). File này là khung để BE 1 tự nối khi có tài liệu:
chỉ cần viết thân 6 hàm dưới đây. Phần còn lại của BE 1 (tự mượn, tự trả, gia hạn, thu phí, bản sao lượt mượn,
nhắc hạn, chặn API quầy bằng 409 MANAGED_BY_ILS) đã chạy sẵn và có test với phần mềm giả lập.

Quy ước:
- patron_id luôn là MÃ SỐ SINH VIÊN (app_user.student_code), không dùng số thẻ.
- Phần mềm từ chối nghiệp vụ (vượt số cuốn, sách đọc tại chỗ, đang nợ phí...) → trả KetQuaLuuThong(ok=False, message=...).
  message hiện thẳng cho bạn đọc, viết tiếng Việt.
- Lỗi kỹ thuật (mất kết nối, 5xx, hết thời gian) → raise ThuVienNgoaiLoi. BE 1 trả 503 ILS_UNAVAILABLE cho app.
- due_date dạng YYYY-MM-DD theo giờ Việt Nam.
- Gọi lặp cùng tham số phải an toàn: muon() cho sách bạn đọc đó đang mượn nên trả ok=True với hạn cũ.
- Thời gian chờ mỗi lời gọi tối đa 8 giây (httpx.Client(timeout=8)).

Kiểm tra: copy tests/test_tich_hop_thu_vien.py, thay ThuVienGia bằng PhanMemRiengAdapter trỏ tới máy chủ thử.
"""

from __future__ import annotations

from app.thu_vien.data.tich_hop.thu_vien_ngoai import (
    KetQuaLuuThong,
    ThongTinBanDocNgoai,
    ThongTinBanSachNgoai,
    ThuVienNgoaiLoi,
)


class PhanMemRiengAdapter:
    mode = "CUSTOM"

    def __init__(self, base_url: str, token: str) -> None:
        self.base_url = base_url
        self.token = token

    def _chua_lam(self, ham: str) -> ThuVienNgoaiLoi:
        return ThuVienNgoaiLoi(
            f"Chưa viết tích hợp phần mềm thư viện riêng: {ham} (app/thu_vien/data/tich_hop/phan_mem_rieng.py)"
        )

    def muon(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        """Mượn cuốn có mã vạch barcode cho bạn đọc patron_id. Trả hạn trả do phần mềm tính."""
        raise self._chua_lam("muon")

    def tra(self, barcode: str) -> KetQuaLuuThong:
        """Trả cuốn có mã vạch barcode. ok=False nếu sách không đang được mượn."""
        raise self._chua_lam("tra")

    def gia_han(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        """Gia hạn. Trả due_date mới, hoặc ok=False kèm lý do (có người đặt trước, hết lượt gia hạn...)."""
        raise self._chua_lam("gia_han")

    def ban_sach(self, barcode: str) -> ThongTinBanSachNgoai:
        """Thông tin bản sách theo mã vạch: có tồn tại không, tên sách, đang mượn hay có sẵn."""
        raise self._chua_lam("ban_sach")

    def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai:
        """Thông tin bạn đọc: có trong phần mềm không, có bị chặn mượn không, tổng phí còn nợ (VND)."""
        raise self._chua_lam("ban_doc")

    def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
        """Báo phần mềm thư viện: bạn đọc đã trả amount đồng qua app (MoMo/VietQR), txn_id để chống ghi trùng."""
        raise self._chua_lam("ghi_nhan_tra_phi")
