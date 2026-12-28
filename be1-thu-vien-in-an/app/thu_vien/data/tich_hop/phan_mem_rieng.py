"""Tích hợp phần mềm thư viện riêng của trường (ILS_MODE=CUSTOM).

Quy ước:
- patron_id luôn là MÃ SỐ SINH VIÊN (app_user.student_code), không dùng số thẻ.
- Phần mềm từ chối nghiệp vụ (vượt số cuốn, sách đọc tại chỗ, đang nợ phí...) → trả KetQuaLuuThong(ok=False, message=...).
- Lỗi kỹ thuật (mất kết nối, 5xx, hết thời gian, chưa cấu hình ILS_CUSTOM_BASE_URL) → raise ThuVienNgoaiLoi (503 ILS_UNAVAILABLE).
- due_date dạng YYYY-MM-DD theo giờ Việt Nam.
- Thời gian chờ mỗi lời gọi tối đa 8 giây (httpx timeout=8).
"""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

import httpx

from app.thu_vien.data.tich_hop.thu_vien_ngoai import (
    KetQuaLuuThong,
    ThongTinBanDocNgoai,
    ThongTinBanSachNgoai,
    ThuVienNgoaiLoi,
)


class PhanMemRiengAdapter:
    mode = "CUSTOM"

    def __init__(self, base_url: str, token: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.token = token

    def _chua_lam(self, ham: str) -> ThuVienNgoaiLoi:
        return ThuVienNgoaiLoi(
            f"Chưa cấu hình URL phần mềm thư viện riêng cho {ham} (app/thu_vien/data/tich_hop/phan_mem_rieng.py)"
        )

    def _call(self, ham: str, method: str, path: str, body: Any = None) -> dict[str, Any]:
        if not self.base_url:
            raise self._chua_lam(ham)
        headers: dict[str, str] = {}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        try:
            r = httpx.request(method, self.base_url + path, json=body, headers=headers, timeout=8)
        except httpx.HTTPError as e:
            raise ThuVienNgoaiLoi(f"Phần mềm thư viện riêng lỗi kết nối ({ham}): {e}") from e
        if r.status_code >= 500:
            raise ThuVienNgoaiLoi(f"Phần mềm thư viện riêng trả lỗi {r.status_code} ({ham})")
        j = r.json() if r.content else {}
        return {**j, "ok": r.is_success and j.get("ok") is not False}

    @staticmethod
    def _kq(j: dict[str, Any]) -> KetQuaLuuThong:
        return KetQuaLuuThong(
            ok=bool(j.get("ok")),
            due_date=j.get("due_date") or j.get("dueDate"),
            title_name=j.get("title_name") or j.get("titleName"),
            message=j.get("message"),
            external_ref=j.get("external_ref") or j.get("externalRef") or j.get("loan_id"),
        )

    def muon(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        """Mượn cuốn có mã vạch barcode cho bạn đọc patron_id (mã số SV). Trả hạn trả do phần mềm tính."""
        return self._kq(self._call("muon", "POST", "/v1/loans", {"student_code": patron_id, "barcode": barcode}))

    def tra(self, barcode: str) -> KetQuaLuuThong:
        """Trả cuốn có mã vạch barcode. ok=False nếu sách không đang được mượn."""
        return self._kq(self._call("tra", "POST", "/v1/returns", {"barcode": barcode}))

    def gia_han(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        """Gia hạn. Trả due_date mới, hoặc ok=False kèm lý do."""
        return self._kq(self._call("gia_han", "POST", "/v1/renewals", {"student_code": patron_id, "barcode": barcode}))

    def ban_sach(self, barcode: str) -> ThongTinBanSachNgoai:
        """Thông tin bản sách theo mã vạch: có tồn tại không, tên sách, đang mượn hay có sẵn."""
        j = self._call("ban_sach", "GET", f"/v1/copies/{quote(barcode, safe='')}")
        return ThongTinBanSachNgoai(
            found=bool(j.get("found", j.get("ok"))),
            title_name=j.get("title_name") or j.get("titleName"),
            circulation_status=j.get("circulation_status") or j.get("circulationStatus"),
            due_date=j.get("due_date") or j.get("dueDate"),
        )

    def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai:
        """Thông tin bạn đọc theo mã số SV: có hợp lệ không, có bị chặn mượn không, tổng phí còn nợ (VND)."""
        j = self._call("ban_doc", "GET", f"/v1/patrons/{quote(patron_id, safe='')}")
        return ThongTinBanDocNgoai(
            valid=bool(j.get("valid", j.get("ok"))),
            blocked=bool(j.get("blocked", False)),
            fee_amount=int(j.get("fee_amount") if j.get("fee_amount") is not None else (j.get("feeAmount") or 0)),
            message=j.get("message"),
        )

    def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
        """Báo phần mềm thư viện: bạn đọc đã trả amount đồng qua app (MoMo/VietQR), txn_id để chống ghi trùng."""
        return self._kq(
            self._call(
                "ghi_nhan_tra_phi",
                "POST",
                f"/v1/patrons/{quote(patron_id, safe='')}/payments",
                {"amount": amount, "txn_id": txn_id},
            )
        )
