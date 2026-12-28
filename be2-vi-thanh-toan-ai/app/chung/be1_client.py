"""HTTP client nội bộ gọi 8 API `/internal/*` sang BE 1 (khớp 100% router `noi_bo` của BE 1)."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import settings
from app.core.loi import AppError


class Be1Client:
    def __init__(
        self,
        base_url: str | None = None,
        service_token: str | None = None,
        timeout: float | None = None,
    ) -> None:
        self.base_url = (base_url or settings.BE1_BASE_URL).rstrip("/")
        self.service_token = service_token or settings.SERVICE_TOKEN
        self.timeout = timeout or settings.BE1_TIMEOUT_SECONDS

    def _call(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        idempotency_key: str | None = None,
        request_id: str | None = None,
    ) -> Any:
        headers: dict[str, str] = {"X-Service-Token": self.service_token}
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        if request_id:
            headers["X-Request-Id"] = request_id
        try:
            r = httpx.request(
                method,
                self.base_url + path,
                json=body,
                params=params,
                headers=headers,
                timeout=self.timeout,
            )
        except httpx.HTTPError as exc:
            raise AppError(503, "BE1_UNAVAILABLE", f"Không kết nối được BE 1: {exc}")
        data = r.json() if r.content else {}
        if r.status_code >= 400:
            raise AppError(
                r.status_code,
                str(data.get("code", "BE1_ERROR")),
                str(data.get("message", f"BE 1 trả lỗi {r.status_code}")),
                data.get("details"),
            )
        return data

    def get_user_internal(self, user_id: str, request_id: str | None = None) -> dict[str, Any]:
        return self._call("GET", f"/internal/users/{quote(user_id, safe='')}", request_id=request_id)

    def get_print_job_internal(self, job_id_or_code: str, request_id: str | None = None) -> dict[str, Any]:
        return self._call("GET", f"/internal/print-jobs/{quote(job_id_or_code, safe='')}", request_id=request_id)

    def notify_print_job_payment_succeeded(
        self,
        job_id: str,
        payment_ref: str,
        amount: int,
        idempotency_key: str | None = None,
        request_id: str | None = None,
    ) -> dict[str, Any]:
        return self._call(
            "POST",
            f"/internal/payments/print-jobs/{quote(job_id, safe='')}/succeeded",
            body={"payment_ref": payment_ref, "amount": amount},
            idempotency_key=idempotency_key,
            request_id=request_id,
        )

    def notify_print_job_payment_failed(
        self,
        job_id: str,
        payment_ref: str,
        idempotency_key: str | None = None,
        request_id: str | None = None,
    ) -> dict[str, Any]:
        return self._call(
            "POST",
            f"/internal/payments/print-jobs/{quote(job_id, safe='')}/failed",
            body={"payment_ref": payment_ref},
            idempotency_key=idempotency_key,
            request_id=request_id,
        )

    def notify_fine_payment_succeeded(
        self,
        fine_id: str,
        payment_ref: str,
        amount: int,
        idempotency_key: str | None = None,
        request_id: str | None = None,
    ) -> dict[str, Any]:
        return self._call(
            "POST",
            f"/internal/payments/fines/{quote(fine_id, safe='')}/succeeded",
            body={"payment_ref": payment_ref, "amount": amount},
            idempotency_key=idempotency_key,
            request_id=request_id,
        )

    def check_print_job_refund(
        self,
        job_id: str,
        requested_by: str,
        amount: int | None = None,
        request_id: str | None = None,
    ) -> dict[str, Any]:
        params: dict[str, Any] = {"requested_by": requested_by}
        if amount is not None:
            params["amount"] = amount
        return self._call(
            "GET",
            f"/internal/print-jobs/{quote(job_id, safe='')}/refund-check",
            params=params,
            request_id=request_id,
        )

    def record_print_job_refund(
        self,
        job_id: str,
        *,
        amount: int | None,
        reason: str,
        requested_by: str,
        approved_by: str | None = None,
        idempotency_key: str | None = None,
        request_id: str | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "amount": amount,
            "reason": reason,
            "requested_by": requested_by,
            "approved_by": approved_by,
        }
        return self._call(
            "POST",
            f"/internal/print-jobs/{quote(job_id, safe='')}/refunds",
            body=payload,
            idempotency_key=idempotency_key,
            request_id=request_id,
        )

    def send_printer_events(
        self,
        events: list[dict[str, Any]],
        idempotency_key: str | None = None,
        request_id: str | None = None,
    ) -> dict[str, Any]:
        return self._call(
            "POST",
            "/internal/print-jobs/events",
            body={"events": events},
            idempotency_key=idempotency_key,
            request_id=request_id,
        )

    def post_internal_callback(
        self,
        callback_path: str,
        body: dict[str, Any],
        idempotency_key: str | None = None,
        request_id: str | None = None,
    ) -> Any:
        if not callback_path.startswith("/internal/"):
            raise AppError(400, "INVALID_CALLBACK_PATH", "Đường dẫn callback BE 1 phải bắt đầu bằng /internal/")
        return self._call("POST", callback_path, body=body, idempotency_key=idempotency_key, request_id=request_id)


be1_client = Be1Client()
