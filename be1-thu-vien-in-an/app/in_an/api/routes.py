"""API phần 03 In ấn: tải file, xem giá, gửi lệnh, theo dõi, hủy; nội bộ cho BE 2 (thanh toán, hoàn tiền)."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request

from app.core.bao_mat import AuthUser, NguoiDung, can_vai_tro, co_quyen_co_so, dich_vu
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.db import db
from app.core.dong_y import yeu_cau_dong_y
from app.core.loi import khong_tim_thay
from app.in_an.api import schemas as s
from app.in_an.domain import hoan_tien, lenh_in, mien_phi, tep_in

router = APIRouter(tags=["03 In ấn"])
quan_tri = APIRouter(prefix="/admin", tags=["03 In ấn – nhân sự"])
noi_bo = APIRouter(prefix="/internal", tags=["Nội bộ BE 2"], dependencies=[Depends(dich_vu)])


@router.post("/print-files", status_code=201, summary="UC-11 Xin URL tải file lên (PUT thẳng lên kho S3)")
def khoi_tao_tep(d: s.KhoiTaoTep, u: AuthUser = Depends(yeu_cau_dong_y)) -> dict[str, Any]:
    return tep_in.khoi_tao(u, d.original_name, d.content_type, d.size_bytes, d.source)


@router.post(
    "/print-files/merge-images",
    status_code=201,
    summary="UC-11 Gộp nhiều ảnh (tự xoay theo EXIF) thành một file PDF sẵn sàng in",
)
def gop_anh(d: s.GopAnh, u: AuthUser = Depends(yeu_cau_dong_y)) -> dict[str, Any]:
    return tep_in.gop_anh(u, [str(x) for x in d.file_ids], d.original_name)


@router.post(
    "/print-files/google-drive",
    status_code=201,
    summary="UC-11 Nhập file từ Google Drive (xuất Docs/Slides/Sheets sang PDF hoặc tải file hỗ trợ)",
)
def nhap_google_drive(d: s.NhapGoogleDrive, u: AuthUser = Depends(yeu_cau_dong_y)) -> dict[str, Any]:
    return tep_in.nhap_google_drive(u, d.drive_file_id, d.access_token, d.original_name)


@router.post(
    "/print-files/{id}/complete", summary="UC-11 Báo đã tải xong; BE kiểm tra, quét virus, chuyển PDF, đếm trang"
)
def hoan_tat_tep(id: uuid.UUID, u: AuthUser = Depends(yeu_cau_dong_y)) -> dict[str, Any]:
    return tep_in.hoan_tat(u, str(id))


@router.get("/print-files/{id}", summary="Trạng thái xử lý file (PROCESSING → READY / REJECTED), số trang")
def tep_chi_tiet(id: uuid.UUID, u: NguoiDung) -> dict[str, Any]:
    return tep_in.chi_tiet(u, str(id))


@router.get("/print-files/{id}/preview", summary="URL tạm xem trước bản PDF (chỉ chủ file)")
def xem_truoc(id: uuid.UUID, u: NguoiDung) -> dict[str, Any]:
    return tep_in.xem_truoc(u, str(id))


@router.post("/print-jobs/quote", summary="UC-12 Xem giá: tách phần miễn phí và phần trả tiền, giá chốt trong 15 phút")
def bao_gia(d: s.TuyChonIn, u: AuthUser = Depends(yeu_cau_dong_y)) -> dict[str, Any]:
    return lenh_in.bao_gia(u, d.model_dump(mode="json"))


@router.post(
    "/print-jobs",
    status_code=201,
    summary="UC-13 Gửi lệnh (SQ-03). PER_JOB: trả về payment (link MoMo, VietQR). WALLET: giữ tiền ví, 402 nếu thiếu",
)
def tao_lenh(d: s.TaoLenh, req: Request, u: AuthUser = Depends(yeu_cau_dong_y), key: IdemKey = None) -> Any:
    return chay_mot_lan(req, u.id, key, lambda: lenh_in.tao_lenh(u, str(d.quote_id)), status=201)


@router.post(
    "/print-jobs/{id}/retry-hold", summary="Chỉ chế độ WALLET: giữ lại tiền sau khi nạp thêm ví (lệnh HOLD_FAILED)"
)
def giu_lai(id: uuid.UUID, u: AuthUser = Depends(yeu_cau_dong_y)) -> dict[str, Any]:
    def kiem_tra(j: dict[str, Any]) -> None:
        if str(j["user_id"]) != u.id:
            raise khong_tim_thay("lệnh in")

    return lenh_in.thu_giu_lai(str(id), kiem_tra)


@router.get("/me/print-jobs", summary="UC-16 Theo dõi lệnh in của tôi")
def cua_toi(u: NguoiDung, status: str | None = None) -> list[dict[str, Any]]:
    return lenh_in.cua_toi(u, status)


@router.get("/print-jobs/{id}", summary="Chi tiết lệnh in (theo id hoặc mã P-xxxxx), kèm sự kiện máy in")
def chi_tiet(id: str, u: NguoiDung) -> dict[str, Any]:
    return lenh_in.chi_tiet(u, id)


@router.post("/print-jobs/{id}/cancel", summary="UC-16 Hủy lệnh chưa in, nhả tiền và tờ miễn phí")
def huy(id: uuid.UUID, u: NguoiDung) -> dict[str, Any]:
    return lenh_in.huy(u, str(id))


@router.get("/me/free-quota", summary="UC-18 Số tờ miễn phí tháng này")
def to_mien_phi(u: NguoiDung) -> dict[str, Any]:
    user = db.one("SELECT user_group FROM app_user WHERE id = :id", {"id": u.id})
    if not user:
        raise khong_tim_thay("người dùng")
    q = mien_phi.bo_dem(u.id, user["user_group"])
    return {**q, "eligible": mien_phi.duoc_huong(user["user_group"])}


# ----- Nhân sự -----


@quan_tri.get("/print-jobs", summary="UC-32 Theo dõi lệnh in tại cơ sở (không có tên/nội dung file)")
def ds_quan_tri(
    campus_id: uuid.UUID,
    status: str | None = None,
    user_id: uuid.UUID | None = None,
    from_: Annotated[str | None, Query(alias="from")] = None,
    to: str | None = None,
    u: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2", "ACCOUNTANT"),
) -> list[dict[str, Any]]:
    return lenh_in.ds_quan_tri(u, str(campus_id), status, str(user_id) if user_id else None, from_, to)


@quan_tri.get("/print-jobs/stuck", summary="Lệnh đã nhả quá 2 giờ chưa có kết quả từ máy in (cần kiểm tra)")
def treo(u: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2")) -> list[dict[str, Any]]:
    return lenh_in.ds_lenh_treo(u)


@quan_tri.get(
    "/print-jobs/{id}/refund-check",
    summary="SQ-07 Xem trước hoàn tiền trên web: log lỗi máy in, hạn mức theo bạn đọc, có cần quản trị duyệt",
)
def kiem_tra_hoan_web(
    id: uuid.UUID, amount: int | None = None, u: AuthUser = can_vai_tro("LIBRARIAN", "ACCOUNTANT", "SUPPORT_L2")
) -> dict[str, Any]:
    j = db.one("SELECT campus_id FROM print_job WHERE id = :id", {"id": id})
    if not j or not co_quyen_co_so(u, j["campus_id"]):
        raise khong_tim_thay("lệnh in")
    return hoan_tien.kiem_tra(str(id), u.id, amount)


@quan_tri.post(
    "/print-jobs/{id}/refunds",
    status_code=201,
    summary="SQ-07 Hoàn tiền in lỗi từ web (mỗi lệnh một lần). Quản trị tự duyệt; BE 1 nhờ BE 2 hoàn về nguồn thanh toán",
)
def hoan_tu_web(
    id: uuid.UUID, d: s.HoanTienTuWeb, u: AuthUser = can_vai_tro("LIBRARIAN", "ACCOUNTANT", "SUPPORT_L2")
) -> dict[str, Any]:
    return hoan_tien.ghi_nhan_tu_web(u, str(id), d.amount, d.reason)


@quan_tri.get("/print-refunds", summary="Danh sách hoàn tiền in lỗi để đối chiếu (kế toán, thủ thư)")
def ds_hoan(
    campus_id: uuid.UUID | None = None,
    from_: Annotated[str | None, Query(alias="from")] = None,
    to: str | None = None,
    u: AuthUser = can_vai_tro("LIBRARIAN", "ACCOUNTANT", "SUPPORT_L2"),
) -> list[dict[str, Any]]:
    return hoan_tien.ds(u, str(campus_id) if campus_id else None, from_, to)


# ----- Nội bộ: BE 2 gọi (X-Service-Token) -----


@noi_bo.get("/users/{id}", summary="Nhóm và trạng thái người dùng (BE 2 cần biết ai đang in để tính giá)")
def nguoi_dung(id: uuid.UUID) -> dict[str, Any]:
    r = db.one(
        "SELECT id, student_code, email, full_name, user_group, status, home_campus_id FROM app_user WHERE id = :id",
        {"id": id},
    )
    if not r:
        raise khong_tim_thay("người dùng")
    return r


@noi_bo.get("/print-jobs/{id}", summary="Thông tin lệnh in cho hoàn tiền / hỗ trợ (không có nội dung file)")
def lenh(id: str) -> dict[str, Any]:
    j = db.one("SELECT * FROM print_job WHERE id::text = :id OR code = :id", {"id": id})
    if not j:
        raise khong_tim_thay("lệnh in")
    events = db.many(
        "SELECT event_id, event_type, sheets, detail, occurred_at FROM print_event WHERE job_id = :id "
        "ORDER BY occurred_at",
        {"id": j["id"]},
    )
    out = lenh_in.hien_thi(j)
    out.pop("original_name", None)
    return {
        **out,
        "user_id": j["user_id"],
        "hold_ref": j["hold_ref"],
        "payment_ref": j["payment_ref"],
        "settlement": j["settlement"],
        "events": events,
    }


@noi_bo.post(
    "/payments/print-jobs/{id}/succeeded",
    summary="SQ-05 BE 2 báo đã nhận tiền lệnh in (đã kiểm chữ ký IPN). Lệnh sang HELD, chờ nhả tại máy",
)
def da_tra(id: uuid.UUID, d: s.KetQuaThanhToan) -> dict[str, Any]:
    return lenh_in.da_thanh_toan(str(id), d.payment_ref, d.amount)


@noi_bo.post(
    "/payments/print-jobs/{id}/failed", summary="BE 2 báo thanh toán thất bại hoặc bị hủy: hủy lệnh, nhả tờ miễn phí"
)
def loi_tra(id: uuid.UUID, d: s.LoiThanhToan) -> dict[str, Any]:
    return lenh_in.thanh_toan_loi(str(id), d.payment_ref)


@noi_bo.get(
    "/print-jobs/{id}/refund-check",
    summary="SQ-07 Xem trước hoàn tiền: hạn mức theo bạn đọc, log lỗi máy in, có cần quản trị duyệt",
)
def kiem_tra_hoan(id: uuid.UUID, requested_by: uuid.UUID, amount: int | None = None) -> dict[str, Any]:
    return hoan_tien.kiem_tra(str(id), str(requested_by), amount)


@noi_bo.post(
    "/print-jobs/{id}/refunds",
    summary="SQ-07 Ghi nhận hoàn tiền in lỗi (một lần mỗi lệnh, tối đa số đã trừ) và hoàn tờ miễn phí. BE 2 chuyển tiền",
)
def hoan(id: uuid.UUID, d: s.HoanTien) -> dict[str, Any]:
    return hoan_tien.ghi_nhan(
        str(id), d.amount, d.reason, str(d.requested_by), str(d.approved_by) if d.approved_by else None
    )
