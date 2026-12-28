"""Khung tích hợp qua REST API của phần mềm thư viện. ĐƯỜNG DẪN LÀ GIẢ ĐỊNH: sửa theo tài liệu API thật."""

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


class RestAdapter:
    mode = "REST"

    def __init__(self, base_url: str, token: str) -> None:
        if not base_url:
            raise ThuVienNgoaiLoi("Thiếu ILS_REST_BASE_URL")
        self.base_url = base_url.rstrip("/")
        self.token = token

    def _call(self, method: str, path: str, body: Any = None) -> dict[str, Any]:
        try:
            r = httpx.request(
                method, self.base_url + path, json=body, timeout=8, headers={"authorization": f"Bearer {self.token}"}
            )
        except httpx.HTTPError as e:
            raise ThuVienNgoaiLoi(f"ILS lỗi kết nối: {e}")
        if r.status_code >= 500:
            raise ThuVienNgoaiLoi(f"ILS trả lỗi {r.status_code}")
        j = r.json() if r.content else {}
        return {**j, "ok": r.is_success and j.get("ok") is not False}

    @staticmethod
    def _kq(j: dict[str, Any]) -> KetQuaLuuThong:
        return KetQuaLuuThong(
            ok=j["ok"],
            due_date=j.get("dueDate") or j.get("due_date"),
            title_name=j.get("titleName") or j.get("title_name"),
            message=j.get("message"),
            external_ref=j.get("externalRef") or j.get("external_ref") or j.get("transactionId"),
        )

    def muon(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        return self._kq(self._call("POST", "/circulation/checkouts", {"patron": patron_id, "barcode": barcode}))

    def tra(self, barcode: str) -> KetQuaLuuThong:
        return self._kq(self._call("POST", "/circulation/checkins", {"barcode": barcode}))

    def gia_han(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        return self._kq(self._call("POST", "/circulation/renewals", {"patron": patron_id, "barcode": barcode}))

    def ban_sach(self, barcode: str) -> ThongTinBanSachNgoai:
        j = self._call("GET", f"/items/{quote(barcode, safe='')}")
        return ThongTinBanSachNgoai(
            found=bool(j.get("found")),
            title_name=j.get("titleName"),
            circulation_status=j.get("circulationStatus"),
            due_date=j.get("dueDate"),
        )

    def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai:
        j = self._call("GET", f"/patrons/{quote(patron_id, safe='')}")
        return ThongTinBanDocNgoai(
            valid=bool(j.get("valid")),
            blocked=bool(j.get("blocked")),
            fee_amount=int(j.get("feeAmount") or 0),
            message=j.get("message"),
        )

    def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
        return self._kq(
            self._call("POST", f"/patrons/{quote(patron_id, safe='')}/payments", {"amount": amount, "txn_id": txn_id})
        )
