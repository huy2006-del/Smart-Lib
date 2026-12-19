"""Các dịch vụ dùng chung, tạo một lần theo cấu hình. Test thay bằng bản giả qua `ctx.dat_lai(...)`."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.chung.be2.client import Be2Client
from app.chung.be2.fake import Be2Fake
from app.chung.be2.http import Be2Http
from app.chung.luu_tru import KhoFile, KhoFileBoNho, KhoFileS3
from app.chung.thong_bao import DichVuThongBao
from app.core.config import settings


def _be2() -> Be2Client:
    if settings.BE2_MODE == "http":
        return Be2Http(settings.BE2_BASE_URL, settings.SERVICE_TOKEN)
    return Be2Fake()


def _kho() -> KhoFile:
    if settings.STORAGE_MODE == "s3":
        return KhoFileS3(
            settings.S3_BUCKET,
            settings.S3_ENDPOINT,
            settings.S3_REGION,
            settings.S3_ACCESS_KEY,
            settings.S3_SECRET_KEY,
            settings.S3_PUBLIC_ENDPOINT,
        )
    return KhoFileBoNho(settings.PUBLIC_BASE_URL)


@dataclass
class _Ctx:
    be2: Any
    kho: Any
    thong_bao: DichVuThongBao

    def dat_lai(self, be2: Any = None, kho: Any = None, thong_bao: DichVuThongBao | None = None) -> None:
        self.be2 = be2 or _be2()
        self.kho = kho or _kho()
        self.thong_bao = thong_bao or DichVuThongBao()


ctx = _Ctx(be2=_be2(), kho=_kho(), thong_bao=DichVuThongBao())
