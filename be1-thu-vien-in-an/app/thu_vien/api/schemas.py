"""Dữ liệu vào của phần 02 Thư viện."""

import datetime as dt
import uuid
from typing import Literal

from pydantic import BaseModel, Field

LoaiTaiLieu = Literal["BOOK", "THESIS", "RARE"]


class Muon(BaseModel):
    barcode: str = Field(min_length=1, max_length=50)
    # Không cần gửi: BE 1 nhận cơ sở theo Wi-Fi thư viện. Chỉ dùng khi dev (cơ sở chưa cấu hình dải IP)
    campus_id: uuid.UUID | None = None


class TraTaiQuay(BaseModel):
    barcode: str = Field(min_length=1, max_length=50)
    campus_id: uuid.UUID


class MuonTaiQuay(TraTaiQuay):
    reader: str = Field(min_length=1, max_length=100, description="Mã số SV hoặc mã thẻ")


class DatTruoc(BaseModel):
    title_id: uuid.UUID
    pickup_campus_id: uuid.UUID


class MienPhat(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class BaoMat(BaseModel):
    type: Literal["LOST", "DAMAGED"]
    amount: int = Field(ge=0, description="Tiền bồi thường (VND)")
    note: str = Field(max_length=500)


class BanSachNhap(BaseModel):
    barcode: str = Field(min_length=1, max_length=50)
    campus_code: str
    shelf_code: str | None = None


class DauSach(BaseModel):
    isbn: str | None = Field(default=None, max_length=20)
    name: str = Field(min_length=1, max_length=500)
    authors: str | None = None
    publisher: str | None = None
    pub_year: int | None = None
    subject: str | None = None
    material_type: LoaiTaiLieu | None = None


class SuaDauSach(BaseModel):
    isbn: str | None = Field(default=None, max_length=20)
    name: str | None = Field(default=None, min_length=1, max_length=500)
    authors: str | None = None
    publisher: str | None = None
    pub_year: int | None = None
    subject: str | None = None
    material_type: LoaiTaiLieu | None = None


class DauSachNhap(DauSach):
    copies: list[BanSachNhap] | None = None


class NhapHangLoat(BaseModel):
    items: list[DauSachNhap] = Field(max_length=5000)
    dry_run: bool = True


class BanSach(BaseModel):
    title_id: uuid.UUID
    barcode: str = Field(min_length=1, max_length=50)
    campus_id: uuid.UUID
    shelf_code: str | None = Field(default=None, max_length=30)


class ChuyenKe(BaseModel):
    shelf_code: str = Field(min_length=1, max_length=30)


class ChinhSach(BaseModel):
    user_group: Literal["STUDENT", "LECTURER", "STAFF"]
    material_type: LoaiTaiLieu
    max_items: int = Field(ge=0, le=100)
    loan_days: int = Field(ge=0, le=365)
    max_renewals: int = Field(ge=0, le=10)
    renew_days: int = Field(ge=0, le=365)
    fine_per_day: int = Field(ge=0)
    effective_from: dt.date
    effective_to: dt.date | None = None


class KetThucChinhSach(BaseModel):
    effective_to: dt.date


class GiaoDichOffline(BaseModel):
    client_txn_id: str = Field(min_length=8, max_length=64)
    type: Literal["BORROW", "RETURN"]
    reader: str | None = Field(default=None, description="Mã số SV hoặc mã thẻ (bắt buộc với BORROW)")
    barcode: str = Field(min_length=1, max_length=50)
    occurred_at: str = Field(description="ISO 8601 có múi giờ")


class DongBoOffline(BaseModel):
    campus_id: uuid.UUID
    transactions: list[GiaoDichOffline] = Field(max_length=1000)


class GiaiQuyet(BaseModel):
    resolution: str = Field(min_length=1, max_length=1000)


class KetQuaThanhToanPhat(BaseModel):
    payment_ref: str = Field(min_length=1, max_length=100)
    amount: int = Field(ge=0)
