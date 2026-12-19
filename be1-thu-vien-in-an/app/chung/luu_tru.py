"""Kho file chuẩn S3 (BRD 10.1). File in được mã hóa phía server và tự xóa sau khi in."""

from __future__ import annotations

from typing import Any, Protocol
from urllib.parse import quote


class KhoFile(Protocol):
    def url_tai_len(self, key: str, content_type: str, ttl_seconds: int = 900) -> str: ...
    def url_tai_ve(self, key: str, ttl_seconds: int = 300) -> str: ...
    def doc(self, key: str) -> bytes | None: ...
    def ghi(self, key: str, data: bytes, content_type: str) -> None: ...
    def xoa(self, key: str) -> None: ...


class KhoFileBoNho:
    """Kho trong RAM cho dev/test. URL tải lên trỏ về chính BE 1 (/dev-storage/...) để FE thử không cần MinIO."""

    def __init__(self, public_base: str) -> None:
        self.public_base = public_base.rstrip("/")
        self.files: dict[str, tuple[bytes, str]] = {}

    def url_tai_len(self, key: str, content_type: str, ttl_seconds: int = 900) -> str:
        return f"{self.public_base}/dev-storage/{quote(key, safe='')}"

    def url_tai_ve(self, key: str, ttl_seconds: int = 300) -> str:
        return f"{self.public_base}/dev-storage/{quote(key, safe='')}"

    def doc(self, key: str) -> bytes | None:
        f = self.files.get(key)
        return f[0] if f else None

    def ghi(self, key: str, data: bytes, content_type: str) -> None:
        self.files[key] = (data, content_type)

    def xoa(self, key: str) -> None:
        self.files.pop(key, None)


class KhoFileS3:
    """S3 / MinIO / kho S3-compatible của cloud trong nước. Mã hóa SSE AES256."""

    def __init__(
        self, bucket: str, endpoint: str, region: str, access_key: str, secret_key: str, public_endpoint: str = ""
    ) -> None:
        import boto3

        self.bucket = bucket
        kw: dict[str, Any] = {
            "region_name": region,
            "aws_access_key_id": access_key,
            "aws_secret_access_key": secret_key,
        }
        if endpoint:
            kw["endpoint_url"] = endpoint
        self.s3 = boto3.client("s3", **kw)
        # URL ký sẵn phải dùng địa chỉ mà điện thoại / agent truy cập được (khác địa chỉ nội bộ Docker)
        self.s3_public = boto3.client("s3", **{**kw, "endpoint_url": public_endpoint}) if public_endpoint else self.s3

    def url_tai_len(self, key: str, content_type: str, ttl_seconds: int = 900) -> str:
        return self.s3_public.generate_presigned_url(
            "put_object",
            Params={"Bucket": self.bucket, "Key": key, "ContentType": content_type, "ServerSideEncryption": "AES256"},
            ExpiresIn=ttl_seconds,
        )

    def url_tai_ve(self, key: str, ttl_seconds: int = 300) -> str:
        return self.s3_public.generate_presigned_url(
            "get_object", Params={"Bucket": self.bucket, "Key": key}, ExpiresIn=ttl_seconds
        )

    def doc(self, key: str) -> bytes | None:
        try:
            return self.s3.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except self.s3.exceptions.NoSuchKey:
            return None

    def ghi(self, key: str, data: bytes, content_type: str) -> None:
        self.s3.put_object(
            Bucket=self.bucket, Key=key, Body=data, ContentType=content_type, ServerSideEncryption="AES256"
        )

    def xoa(self, key: str) -> None:
        self.s3.delete_object(Bucket=self.bucket, Key=key)
