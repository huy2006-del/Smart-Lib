"""Dữ liệu vào của phần 01 Định danh."""

import uuid
from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class DangNhapGoogle(BaseModel):
    id_token: str


class DangNhapDev(BaseModel):
    email: EmailStr
    full_name: str | None = Field(default=None, max_length=200)


class LamMoi(BaseModel):
    refresh_token: str


class DongY(BaseModel):
    consent_version: str = Field(min_length=1, max_length=20)


class ThemThe(BaseModel):
    card_type: Literal["MAGNETIC", "NFC", "BARCODE"]
    card_value: str = Field(min_length=1, max_length=100)


class DatNhanSu(BaseModel):
    role: Literal["LIBRARIAN", "ADMIN", "SUPPORT_L2", "ACCOUNTANT"]
    campus_ids: list[uuid.UUID]
    allowed_networks: list[str] | None = Field(default=None, max_length=20)


class TaoCoSo(BaseModel):
    code: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=200)
    is_pilot: bool = False


class MaXacThuc(BaseModel):
    code: str = Field(pattern=r"^\d{6}$", description="Mã gồm 6 chữ số")


class YeuCauDuLieu(BaseModel):
    kind: Literal["DELETE"]
    reason: str | None = Field(default=None, max_length=1000)


class XuLyYeuCau(BaseModel):
    approve: bool
    note: str | None = Field(default=None, max_length=1000)


class KhoaTaiKhoan(BaseModel):
    reason: str = Field(min_length=3, max_length=500, description="Lý do khóa / mở khóa thủ công")


class MangCoSo(BaseModel):
    cidrs: list[str] = Field(max_length=50)


class DangKyThietBi(BaseModel):
    platform: Literal["FCM", "APNS"]
    token: str = Field(min_length=1, max_length=512)
