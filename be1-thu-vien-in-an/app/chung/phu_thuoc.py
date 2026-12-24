"""Các dịch vụ dùng chung, tạo một lần theo cấu hình. Test thay bằng bản giả qua `ctx.dat_lai(...)`."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.chung.be2.client import Be2Client
from app.chung.be2.fake import Be2Fake
from app.chung.be2.http import Be2Http
from app.chung.luu_tru import KhoFile, KhoFileBoNho, KhoFileS3
from app.chung.thong_bao import CauHinhThongBao, DichVuThongBao
from app.core.config import settings


def _be2() -> Be2Client:
    if settings.BE2_MODE == "http":
        return Be2Http(settings.BE2_BASE_URL, settings.SERVICE_TOKEN)
    return Be2Fake()


def _kho() -> KhoFile:
    if settings.ENVIRONMENT in {"production", "prod"}:
        if settings.STORAGE_MODE != "s3" or not (
            settings.S3_BUCKET and settings.S3_ACCESS_KEY and settings.S3_SECRET_KEY
        ):
            raise RuntimeError("Production bắt buộc dùng STORAGE_MODE=s3 và cấu hình S3 đầy đủ")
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


def _thong_bao() -> DichVuThongBao:
    return DichVuThongBao(
        CauHinhThongBao(
            mode=settings.PUSH_MODE,
            fcm_project_id=settings.FCM_PROJECT_ID,
            fcm_sa_json=settings.FCM_SA_JSON,
            apns_key_id=settings.APNS_KEY_ID,
            apns_team_id=settings.APNS_TEAM_ID,
            apns_bundle_id=settings.APNS_BUNDLE_ID,
            apns_private_key=settings.APNS_PRIVATE_KEY,
            apns_use_sandbox=settings.APNS_USE_SANDBOX,
        )
    )


@dataclass
class _Ctx:
    be2: Any
    kho: Any
    thong_bao: DichVuThongBao

    def dat_lai(self, be2: Any = None, kho: Any = None, thong_bao: DichVuThongBao | None = None) -> None:
        self.be2 = be2 or _be2()
        self.kho = kho or _kho()
        self.thong_bao = thong_bao or _thong_bao()


ctx = _Ctx(be2=_be2(), kho=_kho(), thong_bao=_thong_bao())
