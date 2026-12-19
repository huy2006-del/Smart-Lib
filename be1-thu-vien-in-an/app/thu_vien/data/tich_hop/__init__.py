"""Chọn adapter phần mềm thư viện theo ILS_MODE. Test thay bằng bản giả qua `dat_thu_vien_ngoai(...)`."""

from __future__ import annotations

from typing import Any

from app.core.config import settings
from app.thu_vien.data.tich_hop.thu_vien_ngoai import KhongTichHop


def tao_thu_vien_ngoai() -> Any:
    m = settings.ILS_MODE
    if m == "SIP2":
        from app.thu_vien.data.tich_hop.sip2 import CauHinhSip2, Sip2Adapter

        return Sip2Adapter(
            CauHinhSip2(
                institution=settings.SIP2_INSTITUTION,
                location=settings.SIP2_LOCATION,
                user=settings.SIP2_USER,
                password=settings.SIP2_PASSWORD,
                host=settings.SIP2_HOST,
                port=settings.SIP2_PORT,
                timeout_ms=settings.SIP2_TIMEOUT_MS,
                encoding=settings.SIP2_ENCODING,
            )
        )
    if m == "REST":
        from app.thu_vien.data.tich_hop.rest import RestAdapter

        return RestAdapter(settings.ILS_REST_BASE_URL, settings.ILS_REST_TOKEN)
    if m == "CUSTOM":
        from app.thu_vien.data.tich_hop.phan_mem_rieng import PhanMemRiengAdapter

        return PhanMemRiengAdapter(settings.ILS_CUSTOM_BASE_URL, settings.ILS_CUSTOM_TOKEN)
    return KhongTichHop()


class _Ils:
    def __init__(self) -> None:
        self.hien_tai: Any = None

    def get(self) -> Any:
        if self.hien_tai is None:
            self.hien_tai = tao_thu_vien_ngoai()
        return self.hien_tai


ils = _Ils()


def thu_vien_ngoai() -> Any:
    return ils.get()


def dat_thu_vien_ngoai(x: Any) -> None:
    """Thay adapter (test hoặc đổi cấu hình lúc chạy). None = tạo lại theo ILS_MODE."""
    ils.hien_tai = x
