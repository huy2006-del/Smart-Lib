"""Tích hợp qua REST API chuẩn của phần mềm thư viện (ILS_MODE=REST)."""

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
        try:
            j = r.json() if r.content else {}
        except ValueError:
            j = {}
        return {**j, "ok": r.is_success and j.get("ok") is not False}

    @staticmethod
    def _kq(j: dict[str, Any]) -> KetQuaLuuThong:
        return KetQuaLuuThong(
            ok=j["ok"],
            due_date=j.get("dueDate") or j.get("due_date"),
            title_name=j.get("titleName") or j.get("title_name"),
            message=j.get("message"),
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
            title_name=j.get("titleName") or j.get("title_name"),
            circulation_status=j.get("circulationStatus") or j.get("circulation_status"),
            due_date=j.get("dueDate") or j.get("due_date"),
        )

    def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai:
        j = self._call("GET", f"/patrons/{quote(patron_id, safe='')}")
        fee = j.get("feeAmount") if j.get("feeAmount") is not None else j.get("fee_amount")
        return ThongTinBanDocNgoai(
            valid=bool(j.get("valid")),
            blocked=bool(j.get("blocked")),
            fee_amount=int(fee or 0),
            message=j.get("message"),
        )

    def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
        return self._kq(
            self._call("POST", f"/patrons/{quote(patron_id, safe='')}/payments", {"amount": amount, "txn_id": txn_id})
        )
