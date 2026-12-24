"""Kiểu JSON cho các router chưa khai response_model. Chỉ dùng khi xuất OpenAPI."""

from datetime import date, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from app.may_in_su_co.data.models import IncidentMode
from app.thu_vien.data.models import Copy, Loan, OfflineConflict, Title


class KetQuaThanhToanAPI(BaseModel):
    payment_ref: str
    pay_url: str | None
    qr_content: str | None
    expires_at: str


class SachTimKiem(BaseModel):
    id: UUID
    isbn: str | None
    name: str
    authors: str | None
    publisher: str | None
    pub_year: int | None
    subject: str | None
    material_type: str


class SachTonKho(SachTimKiem):
    total_copies: int
    available_copies: int


class TrangSach(BaseModel):
    items: list[SachTonKho]
    total: int
    page: int
    size: int


class TonKho(BaseModel):
    campus_id: UUID
    code: str
    name: str
    total: int
    available: int
    earliest_due: date | None


class SachChiTiet(SachTimKiem):
    availability: list[TonKho]
    shelves: list[dict[str, Any]]
    waiting_reservations: int


class BanSachTraCuu(BaseModel):
    id: UUID
    barcode: str
    title_id: UUID
    title_name: str
    campus_id: UUID
    campus_code: str
    shelf_code: str | None
    status: str


class KetQuaNhap(BaseModel):
    titles: int
    copies: int
    errors: list[dict[str, Any]]
    imported: bool


class KetQuaMuon(BaseModel):
    loan: Loan
    title_name: str
    barcode: str


class KetQuaTra(BaseModel):
    loan_id: UUID
    returned_at: datetime
    days_late: int
    fine_amount: int
    held_for_reservation: bool


class LuotMuon(BaseModel):
    id: UUID
    due_date: date
    borrowed_at: datetime
    returned_at: datetime | None
    renew_count: int
    channel: str
    barcode: str
    campus_id: UUID
    title_id: UUID
    title_name: str
    authors: str | None
    max_renewals: int
    overdue: bool


class LuotMuonTaiCoSo(BaseModel):
    id: UUID
    copy_id: UUID
    user_id: UUID | None
    user_group: str | None
    external_ref: str | None
    policy_id: UUID
    borrow_campus_id: UUID
    return_campus_id: UUID | None
    borrowed_at: datetime
    due_date: date
    returned_at: datetime | None
    renew_count: int
    channel: str
    client_txn_id: str | None
    handled_by: UUID | None
    barcode: str
    title_name: str
    full_name: str
    student_code: str | None


class TrangThaiDat(BaseModel):
    id: UUID
    status: str


class LuotDat(TrangThaiDat):
    title_id: UUID
    user_id: UUID
    pickup_campus_id: UUID
    copy_id: UUID | None
    hold_until: datetime | None
    created_at: datetime
    queue_position: int | None
    title_name: str | None = None


class KetQuaOffline(BaseModel):
    client_txn_id: str
    result: str
    loan_id: UUID | None = None
    fine_amount: int | None = None
    reason: str | None = None
    message: str | None = None


class KhoanPhat(BaseModel):
    id: UUID
    loan_id: UUID | None
    user_id: UUID | None
    fine_type: str
    amount: int
    status: str
    payment_ref: str | None
    ils_sync: str
    note: str | None
    created_at: datetime
    updated_at: datetime


class ChiTietPhat(KhoanPhat):
    title_name: str | None
    barcode: str | None = None
    due_date: date | None
    returned_at: datetime | None


class TraPhatAPI(KhoanPhat):
    returned_at: datetime | None = None
    payment: KetQuaThanhToanAPI | None = None


class ChinhSachAPI(BaseModel):
    id: UUID
    user_group: str
    material_type: str
    max_items: int
    loan_days: int
    max_renewals: int
    renew_days: int
    fine_per_day: int
    effective_from: date
    effective_to: date | None


class BaoCaoThuVien(BaseModel):
    from_: str = Field(alias="from")
    to: str
    campus_id: UUID | None
    loans: int
    returns: int
    app_loans: int
    overdue_now: int
    app_loan_rate_pct: float
    daily: list[dict[str, Any]]
    top_titles: list[dict[str, Any]]
    fines: dict[str, int]


class TaiLen(BaseModel):
    file_id: UUID
    upload_url: str
    upload_method: str
    upload_headers: dict[str, str]
    delete_after: datetime


class TepChiTiet(BaseModel):
    id: UUID
    original_name: str
    content_type: str
    size_bytes: int
    source: str
    status: str
    page_count: int | None
    scan_status: str
    reject_reason: str | None
    delete_after: datetime


class XemTruoc(BaseModel):
    url: str
    expires_in: int


class DinhMuc(BaseModel):
    year_month: str
    granted: int
    remaining: int


class DinhMucThang(DinhMuc):
    used: int
    held: int
    eligible: bool


class BaoGiaAPI(BaseModel):
    quote_id: UUID
    pages_selected: int
    sheets: int
    free_sheets: int
    paid_sheets: int
    unit_price: int
    total: int
    incident_mode: bool
    free_quota: DinhMuc | None
    expires_at: datetime


class LenhTreo(BaseModel):
    id: UUID
    code: str
    campus_id: UUID
    printer_id: str | None
    printer_name: str | None
    released_at: datetime | None
    sheets_printed: int
    sheets_planned: int


class LenhAPI(LenhTreo):
    status: str
    status_reason: str | None
    file_id: UUID
    copies: int
    paper_size: str
    color: str
    duplex: bool
    page_range: str | None
    free_sheets_held: int
    free_sheets_used: int
    unit_price: int
    amount_held: int
    amount_captured: int
    payment_mode: str
    amount_paid: int
    amount_refunded: int
    incident_mode: bool
    expires_at: datetime | None
    finished_at: datetime | None
    created_at: datetime


class LenhBanDoc(LenhAPI):
    original_name: str | None = None
    payment: KetQuaThanhToanAPI | None = None


class LenhQuanTri(LenhAPI):
    student_code: str | None
    full_name: str | None


class SuKienAPI(BaseModel):
    event_id: str
    event_type: str
    sheets: int | None
    detail: str | None
    occurred_at: datetime


class LenhChiTiet(LenhAPI):
    events: list[SuKienAPI]
    original_name: str | None = None


class LenhNoiBo(LenhAPI):
    events: list[SuKienAPI]
    user_id: UUID | None
    hold_ref: str | None
    payment_ref: str | None
    settlement: str


class KiemTraHoan(BaseModel):
    job_id: UUID
    max_amount: int
    amount: int
    free_sheets: int
    has_error_log: bool
    events: list[dict[str, Any]]
    reader_30d: dict[str, int]
    allowed_for_librarian: bool
    requires_admin: bool
    reasons: list[str]


class KetQuaHoan(BaseModel):
    refund_id: UUID
    job_id: UUID
    amount: int
    free_sheets: int
    payment_mode: str
    payment_ref: str | None
    hold_ref: str | None
    user_id: UUID | None
    transfer_status: str


class HoanQuanTri(BaseModel):
    id: UUID
    job_id: UUID
    job_code: str
    campus_id: UUID
    amount: int
    free_sheets: int
    reason: str
    has_error_log: bool
    transfer_status: str
    created_at: datetime
    student_code: str | None
    full_name: str | None
    requested_by_name: str | None
    approved_by_name: str | None


class DaNha(BaseModel):
    id: UUID
    code: str
    sheets: int


class BoQua(BaseModel):
    id: UUID
    code: str
    reason: str


class NhaLenhAPI(BaseModel):
    printer: dict[str, str]
    released: list[DaNha]
    skipped: list[BoQua]


class KetQuaSuKien(BaseModel):
    event_id: str
    accepted: bool
    reason: str | None = None


class NhanSuKien(BaseModel):
    results: list[KetQuaSuKien]


class SuCoAPI(BaseModel):
    id: UUID
    scope: str
    campus_id: UUID | None
    source: str
    external_ref: str | None
    activated_by: UUID | None
    reason: str
    per_user_sheet_limit: int
    started_at: datetime
    auto_end_at: datetime
    ended_at: datetime | None
    ended_by: UUID | None
    sheets_used: int
    lost_revenue: int


class BaoCaoSuCo(BaseModel):
    incident: IncidentMode
    totals: dict[str, Any]
    by_user: list[dict[str, Any]]


NGHIEP_VU: dict[str, Any] = {
    "02-tim": TrangSach,
    "02-chi_tiet": SachChiTiet,
    "02-muon": KetQuaMuon,
    "02-tra": KetQuaTra,
    "02-gia_han": Loan,
    "02-cua_toi": list[LuotMuon],
    "02-dat": LuotDat,
    "02-dat_cua_toi": list[LuotDat],
    "02-huy": TrangThaiDat,
    "02-phat_cua_toi": list[ChiTietPhat],
    "02-tra_phat": TraPhatAPI,
    "02-muon_quay": KetQuaMuon,
    "02-tra_quay": KetQuaTra,
    "02-dong_bo": list[KetQuaOffline],
    "02-xung_dot": list[OfflineConflict],
    "02-giai_quyet": OfflineConflict,
    "02-ds_muon": list[LuotMuonTaiCoSo],
    "02-tao_dau_sach": Title,
    "02-sua_dau_sach": Title,
    "02-tao_ban_sach": Copy,
    "02-ds_ban_sach": list[BanSachTraCuu],
    "02-chuyen_ke": Copy,
    "02-bao_mat": KhoanPhat,
    "02-nhap": KetQuaNhap,
    "02-ds_phat": list[ChiTietPhat],
    "02-mien": KhoanPhat,
    "02-ds_chinh_sach": list[ChinhSachAPI],
    "02-tao_chinh_sach": ChinhSachAPI,
    "02-ket_thuc": ChinhSachAPI,
    "02-bao_cao_tv": BaoCaoThuVien,
    "Nội-da_tra_phat": KhoanPhat,
    "03-khoi_tao_tep": TaiLen,
    "03-gop_anh": TepChiTiet,
    "03-nhap_google_drive": TepChiTiet,
    "03-hoan_tat_tep": TepChiTiet,
    "03-tep_chi_tiet": TepChiTiet,
    "03-xem_truoc": XemTruoc,
    "03-bao_gia": BaoGiaAPI,
    "03-tao_lenh": LenhBanDoc,
    "03-giu_lai": LenhBanDoc,
    "03-cua_toi": list[LenhBanDoc],
    "03-chi_tiet": LenhChiTiet,
    "03-huy": LenhAPI,
    "03-to_mien_phi": DinhMucThang,
    "03-ds_quan_tri": list[LenhQuanTri],
    "03-treo": list[LenhTreo],
    "03-kiem_tra_hoan_web": KiemTraHoan,
    "03-hoan_tu_web": KetQuaHoan,
    "03-ds_hoan": list[HoanQuanTri],
    "Nội-lenh": LenhNoiBo,
    "Nội-da_tra": LenhAPI,
    "Nội-loi_tra": LenhAPI,
    "Nội-kiem_tra_hoan": KiemTraHoan,
    "Nội-hoan": KetQuaHoan,
    "04-nha_tai_may": NhaLenhAPI,
    "04-dang_bat": IncidentMode | None,
    "04-bat": IncidentMode,
    "04-ds": list[SuCoAPI],
    "04-tat": IncidentMode,
    "04-bao_cao": BaoCaoSuCo,
    "Nội-su_kien": NhanSuKien,
}
