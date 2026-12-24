"""Tích hợp phần mềm thư viện riêng của trường (ILS_MODE=CUSTOM)."""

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


def _han_tra(v: Any) -> str | None:
    if not v:
        return None
    s = str(v).strip()
    return s[:10] if len(s) >= 10 else s


class PhanMemRiengAdapter:
    mode = "CUSTOM"

    def __init__(self, base_url: str, token: str) -> None:
        if not base_url:
            raise ThuVienNgoaiLoi("Thiếu ILS_CUSTOM_BASE_URL")
        self.base_url = base_url.rstrip("/")
        self.token = token

    def _call(
        self, method: str, path: str, body: Any = None, idem_key: str | None = None
    ) -> tuple[int, dict[str, Any]]:
        headers: dict[str, str] = {}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if idem_key:
            headers["Idempotency-Key"] = idem_key
        try:
            with httpx.Client(timeout=8) as client:
                r = client.request(method, self.base_url + path, json=body, headers=headers)
        except httpx.HTTPError as e:
            raise ThuVienNgoaiLoi(f"Phần mềm thư viện lỗi kết nối: {e}")
        if r.status_code >= 500:
            raise ThuVienNgoaiLoi(f"Phần mềm thư viện trả lỗi {r.status_code}")
        try:
            j = r.json() if r.content else {}
        except ValueError:
            j = {}
        if not isinstance(j, dict):
            j = {}
        ok = r.is_success and j.get("ok") is not False and j.get("success") is not False
        return r.status_code, {**j, "ok": ok}

    @staticmethod
    def _kq(j: dict[str, Any]) -> KetQuaLuuThong:
        return KetQuaLuuThong(
            ok=bool(j.get("ok")),
            due_date=_han_tra(j.get("due_date") or j.get("dueDate")),
            title_name=j.get("title_name") or j.get("titleName"),
            message=j.get("message") or j.get("error"),
        )

    def muon(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        """Mượn cuốn có mã vạch barcode cho bạn đọc patron_id (mã số sinh viên)."""
        _, j = self._call(
            "POST",
            "/api/v1/circulation/borrow",
            {"patron_id": patron_id, "barcode": barcode},
            idem_key=f"borrow:{patron_id}:{barcode}",
        )
        return self._kq(j)

    def tra(self, barcode: str) -> KetQuaLuuThong:
        """Trả cuốn có mã vạch barcode. ok=False nếu sách không đang được mượn."""
        _, j = self._call("POST", "/api/v1/circulation/return", {"barcode": barcode})
        return self._kq(j)

    def gia_han(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        """Gia hạn lượt mượn cho bạn đọc patron_id."""
        _, j = self._call(
            "POST",
            "/api/v1/circulation/renew",
            {"patron_id": patron_id, "barcode": barcode},
        )
        return self._kq(j)

    def ban_sach(self, barcode: str) -> ThongTinBanSachNgoai:
        """Thông tin bản sách theo mã vạch: có tồn tại không, tên sách, trạng thái lưu thông."""
        status, j = self._call("GET", f"/api/v1/items/{quote(barcode, safe='')}")
        if status == 404:
            return ThongTinBanSachNgoai(found=False)
        title = j.get("title_name") or j.get("titleName")
        found = bool(j["found"]) if "found" in j else bool(j.get("ok") and title)
        return ThongTinBanSachNgoai(
            found=found,
            title_name=title,
            circulation_status=j.get("circulation_status") or j.get("circulationStatus"),
            due_date=_han_tra(j.get("due_date") or j.get("dueDate")),
        )

    def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai:
        """Thông tin bạn đọc theo mã số sinh viên: hợp lệ, bị chặn mượn, tổng phí còn nợ (VND)."""
        status, j = self._call("GET", f"/api/v1/patrons/{quote(patron_id, safe='')}")
        if status == 404:
            return ThongTinBanDocNgoai(
                valid=False, blocked=True, fee_amount=0, message=j.get("message") or "Không tìm thấy bạn đọc"
            )
        fee_raw = j.get("fee_amount") if j.get("fee_amount") is not None else j.get("feeAmount")
        return ThongTinBanDocNgoai(
            valid=bool(j["valid"]) if "valid" in j else bool(j.get("ok")),
            blocked=bool(j.get("blocked")),
            fee_amount=int(fee_raw or 0),
            message=j.get("message"),
        )

    def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
        """Báo phần mềm thư viện bạn đọc đã trả amount đồng qua app, txn_id chống ghi trùng."""
        _, j = self._call(
            "POST",
            f"/api/v1/patrons/{quote(patron_id, safe='')}/fee-payments",
            {"amount": amount, "txn_id": txn_id},
            idem_key=f"fee:{txn_id}",
        )
        return self._kq(j)
