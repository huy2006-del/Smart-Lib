"""Dữ liệu vào của phần 03 In ấn."""

import uuid
from typing import Literal

from pydantic import BaseModel, Field


class KhoiTaoTep(BaseModel):
    original_name: str = Field(min_length=1, max_length=300, examples=["BaoCao_TTCS_Nhom5.pdf"])
    content_type: str = Field(examples=["application/pdf"], description="PDF, docx, doc, image/jpeg, image/png")
    size_bytes: int = Field(ge=1, examples=[1048576])
    source: Literal["UPLOAD", "CAMERA", "GOOGLE_DRIVE"] | None = None


class GopAnh(BaseModel):
    file_ids: list[uuid.UUID] = Field(min_length=2, max_length=30, description="Danh sách file ảnh đã tải lên để gộp")
    original_name: str = Field(default="merged-images.pdf", min_length=1, max_length=300)


class NhapGoogleDrive(BaseModel):
    drive_file_id: str = Field(min_length=1, max_length=200)
    access_token: str = Field(min_length=1, max_length=4096)
    original_name: str | None = Field(default=None, max_length=300)


class TuyChonIn(BaseModel):
    file_id: uuid.UUID
    campus_id: uuid.UUID = Field(description="Cơ sở sẽ đến in")
    copies: int = Field(ge=1, le=100, examples=[1])
    paper_size: Literal["A4", "A3"]
    color: Literal["BW", "COLOR"]
    duplex: bool
    page_range: str | None = Field(default=None, max_length=100, pattern=r"^[\d,\s-]*$", examples=["1-3,5"])


class TaoLenh(BaseModel):
    quote_id: uuid.UUID = Field(description="quote_id lấy từ POST /print-jobs/quote")


class KetQuaThanhToan(BaseModel):
    payment_ref: str = Field(min_length=1, max_length=100, description="Mã thanh toán BE 2 đã trả khi tạo lệnh")
    amount: int = Field(ge=0)


class LoiThanhToan(BaseModel):
    payment_ref: str = Field(min_length=1, max_length=100)


class HoanTien(BaseModel):
    amount: int | None = Field(default=None, ge=0, description="Bỏ trống = toàn bộ số đã trừ của lệnh")
    reason: str = Field(min_length=3, max_length=500)
    requested_by: uuid.UUID = Field(description="Thủ thư đề xuất")
    approved_by: uuid.UUID | None = Field(
        default=None, description="Quản trị duyệt (khi vượt hạn mức hoặc không có log lỗi)"
    )


class HoanTienTuWeb(BaseModel):
    amount: int | None = Field(default=None, ge=0, description="Bỏ trống = toàn bộ số đã trừ của lệnh")
    reason: str = Field(min_length=3, max_length=500)
