"""Gọi BE 2 qua HTTP. Đường dẫn theo sơ đồ tuần tự SQ-03 → SQ-07, SQ-11. Khi BE 2 chốt OpenAPI chỉ sửa file này."""

from __future__ import annotations

import logging
from typing import Any
from urllib.parse import quote

import httpx
from fastapi.encoders import jsonable_encoder

from app.chung.be2.client import BaoGiaKetQua, Be2Error, MayIn, PhieuThanhToan

log = logging.getLogger("be2.http")


class Be2Http:
    def __init__(self, base_url: str, service_token: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.service_token = service_token

    def _call(self, method: str, path: str, body: Any = None, idem: str | None = None) -> Any:
        headers = {"x-service-token": self.service_token}
        if idem:
            headers["idempotency-key"] = idem
        try:
            r = httpx.request(
                method,
                self.base_url + path,
                json=jsonable_encoder(body) if body is not None else None,
                headers=headers,
                timeout=10,
            )
        except httpx.HTTPError as e:
            raise Be2Error(503, "BE2_UNAVAILABLE", f"BE 2 không phản hồi: {e}")
        data = r.json() if r.content else {}
        if r.status_code >= 400:
            raise Be2Error(
                r.status_code, data.get("code", "BE2_ERROR"), data.get("message", f"BE 2 trả lỗi {r.status_code}")
            )
        return data

    def bao_gia(self, **req: Any) -> BaoGiaKetQua:
        return self._call("POST", "/prices/quote", req)

    def giu_tien(self, *, idempotencyKey: str, **body: Any) -> dict[str, str]:
        return self._call("POST", "/wallet/holds", body, idempotencyKey)

    def tru_tien(self, hold_ref: str, amount: int, idempotency_key: str) -> None:
        self._call("POST", f"/wallet/holds/{quote(hold_ref, safe='')}/capture", {"amount": amount}, idempotency_key)

    def nha_tien(self, hold_ref: str, idempotency_key: str) -> None:
        self._call("POST", f"/wallet/holds/{quote(hold_ref, safe='')}/release", {}, idempotency_key)

    def thu_phat(self, *, idempotencyKey: str, **body: Any) -> dict[str, str]:
        return self._call(
            "POST", "/wallet/charges", {**body, "refType": "FINE", "refId": body["fineId"]}, idempotencyKey
        )

    def tao_thanh_toan(self, *, idempotencyKey: str, **body: Any) -> PhieuThanhToan:
        return self._call("POST", "/payments", body, idempotencyKey)

    def hoan_tien(self, *, paymentRef: str, idempotencyKey: str, **body: Any) -> dict[str, str]:
        return self._call("POST", f"/payments/{quote(paymentRef, safe='')}/refunds", body, idempotencyKey)

    def tra_cuu_may_in(self, ma_qr: str) -> MayIn | None:
        try:
            return self._call("GET", f"/printers/by-qr/{quote(ma_qr, safe='')}")
        except Be2Error as e:
            if e.status == 404:
                return None
            raise

    def gui_lenh_toi_may(self, *, printerId: str, idempotencyKey: str, **body: Any) -> dict[str, str]:
        return self._call("POST", f"/printers/{quote(printerId, safe='')}/jobs", body, idempotencyKey)

    def ghi_audit(self, **ev: Any) -> None:
        try:
            self._call("POST", "/audit-logs", ev)
        except Exception as e:  # không chặn nghiệp vụ; log lại để gửi bù
            log.error("Ghi audit thất bại: %s – %s", ev, e)
