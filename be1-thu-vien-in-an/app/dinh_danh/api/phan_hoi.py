"""Kiểu phản hồi để sinh tài liệu, không lọc hoặc thay đổi dữ liệu JSON lúc chạy."""

from datetime import date, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel


class LoiAPI(BaseModel):
    code: str
    message: str
    details: dict[str, Any] | None = None


class BanDoc(BaseModel):
    id: UUID
    student_code: str | None
    email: str
    full_name: str
    user_group: str
    status: str
    home_campus_id: UUID | None


class ThongTin(BanDoc):
    created_at: datetime
    last_synced_at: datetime | None


class TaiKhoan(ThongTin):
    google_subject: str | None
    inactive_since: datetime | None
    anonymized_at: datetime | None


class Quyen(BaseModel):
    user: TaiKhoan
    role: str | None
    can_borrow: bool
    can_print: bool
    consent_required: bool
    consent_version: str


class Phien(Quyen):
    access_token: str
    refresh_token: str
    expires_in: int
    mfa_required: bool
    mfa_enrolled: bool | None


class ThietLapMFA(BaseModel):
    secret: str
    otpauth_url: str


class The(BaseModel):
    id: UUID
    card_type: str
    card_value: str
    active: bool


class TheDaLuu(The):
    user_id: UUID
    created_at: datetime


class HoSo(Quyen):
    campus_ids: list[UUID]
    cards: list[The]
    borrow_block_reasons: list[str]


class DongYThanhCong(BaseModel):
    accepted: bool
    consent_version: str


class RutDongY(BaseModel):
    withdrawn: bool
    can_borrow: bool
    can_print: bool


class MaQR(BaseModel):
    qr_payload: str
    expires_at: datetime
    ttl_seconds: int


class CoSoTomTat(BaseModel):
    id: UUID
    code: str
    name: str


class CoSo(CoSoTomTat):
    is_pilot: bool
    self_service_networks: list[str]


class MangHienTai(BaseModel):
    in_library_network: bool
    campus: CoSoTomTat | None


class TrangThaiBanDoc(BaseModel):
    id: UUID
    student_code: str | None
    full_name: str
    status: str


class TraCuuBanDoc(BanDoc):
    open_loans: int
    unpaid_fines: int


class PhanQuyen(BaseModel):
    user_id: UUID
    role: str
    mfa_required: bool
    allowed_networks: list[str]
    campus_ids: list[UUID]


class NhanSu(PhanQuyen):
    email: str
    full_name: str
    mfa_enrolled: bool


class DaDatLai(BaseModel):
    reset: bool


class DaXoa(BaseModel):
    ok: bool


class YeuCauCaNhan(BaseModel):
    id: UUID
    kind: str
    status: str
    reason: str | None
    note: str | None
    created_at: datetime
    processed_at: datetime | None


class YeuCauDaLuu(YeuCauCaNhan):
    user_id: UUID | None
    processed_by: UUID | None


class YeuCauDangCho(YeuCauDaLuu):
    student_code: str | None
    full_name: str


class LichSuMuon(BaseModel):
    borrowed_at: datetime
    due_date: date
    returned_at: datetime | None
    renew_count: int
    channel: str
    title: str
    barcode: str


class TheCaNhan(BaseModel):
    card_type: str
    card_value: str
    active: bool
    created_at: datetime


class LichSuDongY(BaseModel):
    consent_version: str
    accepted_at: datetime
    withdrawn_at: datetime | None


class LichSuDat(BaseModel):
    status: str
    created_at: datetime
    title: str


class LichSuPhat(BaseModel):
    fine_type: str
    amount: int
    status: str
    created_at: datetime


class LichSuIn(BaseModel):
    code: str
    status: str
    sheets_planned: int
    sheets_printed: int
    amount_captured: int
    amount_refunded: int
    created_at: datetime


class LichSuYeuCau(BaseModel):
    kind: str
    status: str
    created_at: datetime
    processed_at: datetime | None


class LichSuThongBao(BaseModel):
    kind: str
    ref_id: str
    sent_at: datetime


class HanMucMienPhiCaNhan(BaseModel):
    year_month: str
    granted: int
    used: int
    held: int


class HoanTienCaNhan(BaseModel):
    job_id: UUID
    amount: int
    free_sheets: int
    reason: str
    has_error_log: bool
    transfer_status: str
    created_at: datetime


class TepInCaNhan(BaseModel):
    id: UUID
    original_name: str
    content_type: str
    size_bytes: int
    source: str
    status: str
    page_count: int | None
    scan_status: str
    reject_reason: str | None
    created_at: datetime
    deleted_at: datetime | None


class ThietBi(BaseModel):
    id: UUID
    platform: str
    token: str
    active: bool
    updated_at: datetime


class XuatCaNhan(BaseModel):
    generated_at: datetime
    profile: ThongTin | None
    cards: list[TheCaNhan]
    consents: list[LichSuDongY]
    loans: list[LichSuMuon]
    reservations: list[LichSuDat]
    fines: list[LichSuPhat]
    print_jobs: list[LichSuIn]
    print_files: list[TepInCaNhan]
    free_quotas: list[HanMucMienPhiCaNhan]
    print_refunds: list[HoanTienCaNhan]
    notifications: list[LichSuThongBao]
    data_requests: list[LichSuYeuCau]
    retention: dict[str, int]


class SucKhoe(BaseModel):
    status: str
    service: str
    time: datetime


PHAN_HOI: dict[str, Any] = {
    "01-dang_nhap": Phien,
    "01-dang_nhap_dev": Phien,
    "01-lam_moi": Phien,
    "01-mfa_setup": ThietLapMFA,
    "01-mfa_verify": Phien,
    "01-me": HoSo,
    "01-dong_y": DongYThanhCong,
    "01-qr": MaQR,
    "01-co_so_hien_tai": MangHienTai,
    "01-ds_co_so": list[CoSo],
    "01-xuat": XuatCaNhan,
    "01-rut": RutDongY,
    "01-dang_ky_thiet_bi": ThietBi,
    "01-huy_thiet_bi": DaXoa,
    "01-cua_toi": list[YeuCauCaNhan],
    "01-yeu_cau": YeuCauDaLuu,
    "01-mfa_reset": DaDatLai,
    "01-ds_yeu_cau": list[YeuCauDangCho],
    "01-xu_ly": YeuCauDaLuu,
    "01-khoa": TrangThaiBanDoc,
    "01-mo_khoa": TrangThaiBanDoc,
    "01-tim": list[TraCuuBanDoc],
    "01-them_the": TheDaLuu,
    "01-khoa_the": TheDaLuu,
    "01-ds_nhan_su": list[NhanSu],
    "01-dat_nhan_su": PhanQuyen,
    "01-xoa_nhan_su": DaXoa,
    "01-tao_co_so": CoSo,
    "01-dat_mang": CoSo,
    "Nội-nguoi_dung": BanDoc,
    "Hệ-health": SucKhoe,
}
