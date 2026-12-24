"""API phần 02 Thư viện: tra cứu, tự mượn/trả, gia hạn, đặt trước, phạt; quầy, danh mục, chính sách, báo cáo."""

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request

from app.core.bao_mat import AuthUser, IpClient, NguoiDung, can_vai_tro, dich_vu
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.dong_y import yeu_cau_dong_y
from app.core.loi import AppError
from app.thu_vien.api import schemas as s
from app.thu_vien.data.tich_hop import thu_vien_ngoai
from app.thu_vien.domain import bao_cao, chinh_sach, danh_muc, dat_truoc, dong_bo_offline, muon_tra, phat


def khong_tich_hop() -> None:
    """Chặn thao tác mà phần mềm thư viện của trường đảm nhận khi đã tích hợp (ILS_MODE khác NONE):
    mượn / trả tại quầy, biên mục, báo mất / hỏng, đặt trước. Thủ thư làm trên phần mềm thư viện như hiện nay."""
    mode = thu_vien_ngoai().mode
    if mode != "NONE":
        raise AppError(409, "MANAGED_BY_ILS", "Thao tác này làm trên phần mềm thư viện của trường", {"ils_mode": mode})


KhongTichHop = Depends(khong_tich_hop)

router = APIRouter(tags=["02 Thư viện"])
quan_tri = APIRouter(tags=["02 Thư viện – thủ thư"])
noi_bo = APIRouter(prefix="/internal", tags=["Nội bộ BE 2"], dependencies=[Depends(dich_vu)])

# ----- Bạn đọc -----


@router.get("/titles", summary="UC-04 Tra cứu đầu sách (tên, tác giả, ISBN, chủ đề) kèm số bản còn sẵn")
def tim(_: NguoiDung, q: str = "", campus_id: uuid.UUID | None = None, page: int = 1, size: int = 20) -> dict[str, Any]:
    return danh_muc.tim(q.strip(), str(campus_id) if campus_id else None, max(1, page), min(100, max(1, size)))


@router.get("/titles/{id}", summary="UC-04 Chi tiết đầu sách, tồn kho theo cơ sở, vị trí kệ")
def chi_tiet(id: uuid.UUID, _: NguoiDung) -> dict[str, Any]:
    return danh_muc.chi_tiet(str(id))


@router.post("/loans", status_code=201, summary="UC-05 Tự mượn bằng app (SQ-02). Chỉ nhận từ Wi-Fi thư viện")
def muon(d: s.Muon, u: NguoiDung, ip: IpClient, req: Request, key: IdemKey = None) -> Any:
    cid = str(d.campus_id) if d.campus_id else None
    return chay_mot_lan(req, u.id, key, lambda: muon_tra.tu_muon(u, d.barcode, cid, ip), status=201)


@router.post("/returns", status_code=201, summary="UC-06 Tự trả bằng app")
def tra(d: s.Muon, u: NguoiDung, ip: IpClient, req: Request, key: IdemKey = None) -> Any:
    cid = str(d.campus_id) if d.campus_id else None
    return chay_mot_lan(req, u.id, key, lambda: muon_tra.tu_tra(u, d.barcode, cid, ip), status=201)


@router.post("/loans/{id}/renew", status_code=201, summary="UC-07 Gia hạn")
def gia_han(id: uuid.UUID, u: NguoiDung) -> Any:
    return muon_tra.gia_han(u, str(id))


@router.get("/me/loans", summary="Sách đang mượn / lịch sử mượn")
def cua_toi(
    u: NguoiDung, status: Literal["open", "all"] = "open", due_within: int | None = None
) -> list[dict[str, Any]]:
    return muon_tra.cua_toi(u, status != "all", due_within)


@router.post(
    "/reservations", status_code=201, dependencies=[KhongTichHop], summary="UC-08 Đặt trước sách đang có người mượn"
)
def dat(d: s.DatTruoc, u: AuthUser = Depends(yeu_cau_dong_y)) -> dict[str, Any]:
    return dat_truoc.dat(u, str(d.title_id), str(d.pickup_campus_id))


@router.get("/me/reservations", summary="Lượt đặt trước của tôi, kèm vị trí hàng đợi")
def dat_cua_toi(u: NguoiDung) -> list[dict[str, Any]]:
    return dat_truoc.cua_toi(u)


@router.delete("/reservations/{id}", summary="Hủy đặt trước")
def huy(id: uuid.UUID, u: NguoiDung) -> dict[str, Any]:
    return dat_truoc.huy(u, str(id))


@router.get("/me/fines", summary="UC-10 Khoản phạt của tôi")
def phat_cua_toi(u: NguoiDung, status: Literal["UNPAID", "PAID", "WAIVED"] | None = None) -> list[dict[str, Any]]:
    return phat.cua_toi(u, status)


@router.post("/fines/{id}/pay", status_code=201, summary="UC-10 Trả phạt qua MoMo/VietQR (SQ-11)")
def tra_phat(id: uuid.UUID, u: NguoiDung, req: Request, key: IdemKey = None) -> Any:
    return chay_mot_lan(req, u.id, key, lambda: phat.tra(u, str(id)), status=201)


# ----- Thủ thư: quầy (UC-31), danh mục (UC-30), chính sách (UC-41), báo cáo -----

ThuThu = AuthUser


@quan_tri.post("/counter/loans", status_code=201, dependencies=[KhongTichHop], summary="UC-31 Mượn tại quầy")
def muon_quay(d: s.MuonTaiQuay, u: ThuThu = can_vai_tro("LIBRARIAN")) -> dict[str, Any]:
    return muon_tra.muon_tai_quay(u, d.reader, d.barcode, str(d.campus_id))


@quan_tri.post("/counter/returns", status_code=201, dependencies=[KhongTichHop], summary="UC-31 Trả tại quầy")
def tra_quay(d: s.TraTaiQuay, u: ThuThu = can_vai_tro("LIBRARIAN")) -> dict[str, Any]:
    return muon_tra.tra_tai_quay(u, d.barcode, str(d.campus_id))


@quan_tri.post(
    "/counter/sync", status_code=201, dependencies=[KhongTichHop], summary="SQ-09 Đồng bộ giao dịch quầy lúc mất mạng"
)
def dong_bo(d: s.DongBoOffline, u: ThuThu = can_vai_tro("LIBRARIAN")) -> list[dict[str, Any]]:
    return dong_bo_offline.dong_bo(u, str(d.campus_id), [t.model_dump() for t in d.transactions])


@quan_tri.get("/counter/conflicts", summary="SQ-09 Giao dịch offline xung đột chờ xử lý")
def xung_dot(campus_id: uuid.UUID, u: ThuThu = can_vai_tro("LIBRARIAN")) -> list[dict[str, Any]]:
    return dong_bo_offline.ds_xung_dot(u, str(campus_id))


@quan_tri.post("/counter/conflicts/{id}/resolve", status_code=201, summary="SQ-09 Đánh dấu đã xử lý xung đột")
def giai_quyet(id: uuid.UUID, d: s.GiaiQuyet, u: ThuThu = can_vai_tro("LIBRARIAN")) -> Any:
    return dong_bo_offline.giai_quyet(u, str(id), d.resolution)


@quan_tri.get("/admin/loans", summary="Lượt mượn tại cơ sở")
def ds_muon(
    campus_id: uuid.UUID,
    filter: Literal["open", "overdue", "all"] = "open",
    user_id: uuid.UUID | None = None,
    u: ThuThu = can_vai_tro("LIBRARIAN"),
) -> list[dict[str, Any]]:
    return muon_tra.ds_tai_co_so(u, str(campus_id), filter, str(user_id) if user_id else None)


@quan_tri.post("/admin/titles", status_code=201, dependencies=[KhongTichHop], summary="UC-30 Thêm đầu sách")
def tao_dau_sach(d: s.DauSach, ip: IpClient, u: ThuThu = can_vai_tro("LIBRARIAN")) -> dict[str, Any]:
    return danh_muc.tao_dau_sach(u, d.model_dump(), ip)


@quan_tri.patch("/admin/titles/{id}", dependencies=[KhongTichHop], summary="UC-30 Sửa đầu sách")
def sua_dau_sach(id: uuid.UUID, d: s.SuaDauSach, ip: IpClient, u: ThuThu = can_vai_tro("LIBRARIAN")) -> dict[str, Any]:
    return danh_muc.sua_dau_sach(u, str(id), d.model_dump(exclude_unset=True), ip)


@quan_tri.post("/admin/copies", status_code=201, dependencies=[KhongTichHop], summary="UC-30 Thêm bản sách (mã vạch)")
def tao_ban_sach(d: s.BanSach, ip: IpClient, u: ThuThu = can_vai_tro("LIBRARIAN")) -> dict[str, Any]:
    return danh_muc.tao_ban_sach(u, str(d.title_id), d.barcode, str(d.campus_id), d.shelf_code, ip)


@quan_tri.get("/admin/copies", summary="Bản sách theo đầu sách hoặc mã vạch (kèm id để chuyển kệ, báo mất)")
def ds_ban_sach(
    title_id: uuid.UUID | None = None,
    barcode: str | None = None,
    u: ThuThu = can_vai_tro("LIBRARIAN", "SUPPORT_L2"),
) -> list[dict[str, Any]]:
    return danh_muc.ds_ban_sach(u, str(title_id) if title_id else None, barcode)


@quan_tri.patch("/admin/copies/{id}/shelf", dependencies=[KhongTichHop], summary="Chuyển kệ")
def chuyen_ke(id: uuid.UUID, d: s.ChuyenKe, ip: IpClient, u: ThuThu = can_vai_tro("LIBRARIAN")) -> dict[str, Any]:
    return danh_muc.chuyen_ke(u, str(id), d.shelf_code, ip)


@quan_tri.post("/admin/copies/{id}/loss", status_code=201, dependencies=[KhongTichHop], summary="Báo mất / hỏng sách")
def bao_mat(id: uuid.UUID, d: s.BaoMat, ip: IpClient, u: ThuThu = can_vai_tro("LIBRARIAN")) -> Any:
    return phat.bao_mat(u, str(id), d.type, d.amount, d.note, ip)


@quan_tri.post(
    "/admin/catalog/import",
    status_code=201,
    dependencies=[KhongTichHop],
    summary="UC-30 Nhập hàng loạt (dry_run mặc định true)",
)
def nhap(d: s.NhapHangLoat, ip: IpClient, u: ThuThu = can_vai_tro("LIBRARIAN")) -> dict[str, Any]:
    return danh_muc.nhap_hang_loat(u, [i.model_dump() for i in d.items], d.dry_run, ip)


@quan_tri.get("/admin/fines", summary="Khoản phạt của một bạn đọc (thủ thư xem tại quầy)")
def ds_phat(
    user_id: uuid.UUID,
    status: Literal["UNPAID", "PAID", "WAIVED"] | None = None,
    u: ThuThu = can_vai_tro("LIBRARIAN", "ACCOUNTANT", "SUPPORT_L2"),
) -> list[dict[str, Any]]:
    return phat.ds_cua_ban_doc(u, str(user_id), status)


@quan_tri.post("/admin/fines/{id}/waive", status_code=201, summary="Miễn phạt (chỉ quản trị, chốt 16/12)")
def mien(id: uuid.UUID, d: s.MienPhat, ip: IpClient, u: ThuThu = can_vai_tro("LIBRARIAN")) -> Any:
    return phat.mien(u, str(id), d.reason, ip)


@quan_tri.get("/admin/loan-policies", summary="UC-41 Chính sách mượn")
def ds_chinh_sach(active: bool = True, _: ThuThu = can_vai_tro("LIBRARIAN")) -> list[dict[str, Any]]:
    return chinh_sach.ds(active)


@quan_tri.post("/admin/loan-policies", status_code=201, summary="UC-41 Thêm chính sách (không chồng ngày hiệu lực)")
def tao_chinh_sach(d: s.ChinhSach, ip: IpClient, u: ThuThu = can_vai_tro("ADMIN")) -> Any:
    return chinh_sach.tao(u, d.model_dump(mode="json"), ip)


@quan_tri.post("/admin/loan-policies/{id}/end", status_code=201, summary="UC-41 Kết thúc chính sách")
def ket_thuc(id: uuid.UUID, d: s.KetThucChinhSach, ip: IpClient, u: ThuThu = can_vai_tro("ADMIN")) -> Any:
    return chinh_sach.ket_thuc(u, str(id), d.effective_to.isoformat(), ip)


@quan_tri.get("/admin/reports/library", summary="Báo cáo thư viện theo khoảng ngày")
def bao_cao_tv(
    from_: str = Query(alias="from"),
    to: str = Query(),
    campus_id: uuid.UUID | None = None,
    u: ThuThu = can_vai_tro("LIBRARIAN"),
) -> dict[str, Any]:
    return bao_cao.thu_vien(u, from_, to, str(campus_id) if campus_id else None)


# ----- Nội bộ BE 2 -----


@noi_bo.post("/payments/fines/{id}/succeeded", summary="SQ-05 BE 2 báo đã nhận tiền phạt")
def da_tra_phat(id: uuid.UUID, d: s.KetQuaThanhToanPhat) -> Any:
    return phat.da_thanh_toan(str(id), d.payment_ref, d.amount)
