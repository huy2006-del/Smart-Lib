"""API phần 01 Định danh: đăng nhập, 2FA, hồ sơ, dữ liệu cá nhân, quản trị người dùng và cơ sở."""

import uuid
from typing import Any

from fastapi import APIRouter, BackgroundTasks

from app.core.audit import cung_giao_dich, ghi_audit, gui_bu
from app.core.bao_mat import AuthUser, IpClient, NguoiDung, NhanSuChuaCan2FA, can_vai_tro
from app.core.loi import AppError
from app.dinh_danh.api import schemas as s
from app.dinh_danh.domain import du_lieu_ca_nhan, hai_lop, ho_so
from app.dinh_danh.domain.xac_thuc import xac_thuc

router = APIRouter(tags=["01 Định danh"])
quan_tri = APIRouter(prefix="/admin", tags=["01 Định danh – quản trị"])


# ----- Đăng nhập (SQ-01) -----


@router.post("/auth/google", summary="UC-01 Đăng nhập bằng Google (SQ-01)")
@cung_giao_dich
def dang_nhap(d: s.DangNhapGoogle) -> dict[str, Any]:
    return xac_thuc.dang_nhap_google(d.id_token)


@router.post("/auth/dev-login", summary="Đăng nhập thử cho dev/test (chỉ bật khi AUTH_DEV_LOGIN=true)")
@cung_giao_dich
def dang_nhap_dev(d: s.DangNhapDev) -> dict[str, Any]:
    return xac_thuc.dang_nhap_dev(d.email, d.full_name)


@router.post("/auth/refresh", summary="Đổi refresh token lấy access token mới")
def lam_moi(d: s.LamMoi) -> dict[str, Any]:
    return xac_thuc.lam_moi(d.refresh_token)


# ----- 2FA nhân sự -----


@router.post(
    "/auth/mfa/setup",
    status_code=201,
    summary="Nhân sự tạo bí mật TOTP (lần đầu). Trả otpauth_url để quét bằng Google/Microsoft Authenticator",
)
@cung_giao_dich
def mfa_setup(u: NhanSuChuaCan2FA) -> dict[str, Any]:
    return hai_lop.thiet_lap(u)


@router.post("/auth/mfa/verify", summary="Nhập mã 6 số. Đúng thì cấp phiên mới có quyền nhân sự (mfa = true)")
def mfa_verify(u: NhanSuChuaCan2FA, d: s.MaXacThuc) -> dict[str, Any]:
    if not u.role:
        raise AppError(403, "FORBIDDEN", "Chỉ nhân sự được xác minh 2FA")
    if not hai_lop.xac_minh(u.id, d.code):
        raise AppError(401, "MFA_INVALID", "Mã xác thực không đúng hoặc đã dùng")
    return xac_thuc.phien_sau_2fa(u)


# ----- Hồ sơ -----


@router.get("/me", summary="UC-02 Hồ sơ, quyền mượn/in, trạng thái đồng ý dữ liệu")
def me(u: NguoiDung) -> dict[str, Any]:
    return ho_so.ho_so(u.id, u.role, u.campus_ids)


@router.post("/me/consents", status_code=201, summary="UC-02 Đồng ý thu thập dữ liệu theo phiên bản hiện hành")
@cung_giao_dich
def dong_y(u: NguoiDung, d: s.DongY) -> dict[str, Any]:
    return ho_so.dong_y(u.id, d.consent_version)


@router.post(
    "/me/qr-token", status_code=201, summary="UC-03 QR động thay thẻ (hết hạn sau QR_TOKEN_TTL_SECONDS, dùng một lần)"
)
def qr(u: NguoiDung) -> dict[str, Any]:
    return ho_so.tao_qr(u.id)


@router.get(
    "/campuses/current", summary="Cơ sở theo Wi-Fi thư viện đang kết nối (app tự điền, null nếu ngoài thư viện)"
)
def co_so_hien_tai(_: NguoiDung, ip: IpClient) -> dict[str, Any]:
    return ho_so.co_so_theo_mang(ip)


@router.get("/campuses", summary="Danh sách cơ sở")
def ds_co_so(_: NguoiDung) -> list[dict[str, Any]]:
    return ho_so.ds_co_so()


# ----- Dữ liệu cá nhân (UC-22, 23, 24) -----


@router.get("/me/data-export", summary="UC-22 Xem và tải toàn bộ dữ liệu cá nhân của BE 1 và BE 2")
def xuat(u: NguoiDung) -> dict[str, Any]:
    return du_lieu_ca_nhan.xuat(u)


@router.post("/me/consents/withdraw", summary="UC-23 Rút đồng ý: khóa mượn và in cho tới khi đồng ý lại")
@cung_giao_dich
def rut(u: NguoiDung) -> dict[str, Any]:
    return du_lieu_ca_nhan.rut_dong_y(u)


@router.post("/me/devices", status_code=201, summary="Đăng ký token thiết bị nhận thông báo đẩy (FCM / APNs)")
def dang_ky_thiet_bi(u: NguoiDung, d: s.DangKyThietBi) -> dict[str, Any]:
    return ho_so.dang_ky_thiet_bi(u.id, d.platform, d.token)


@router.delete("/me/devices/{token}", summary="Hủy đăng ký token thiết bị nhận thông báo đẩy")
def huy_thiet_bi(token: str, u: NguoiDung) -> dict[str, bool]:
    return ho_so.huy_thiet_bi(u.id, token)


@router.post("/me/data-requests", status_code=201, summary="UC-24 Yêu cầu xóa dữ liệu (ẩn danh hóa). Quản trị xử lý")
def yeu_cau(u: NguoiDung, d: s.YeuCauDuLieu) -> Any:
    return du_lieu_ca_nhan.tao_yeu_cau(u, d.kind, d.reason)


@router.get("/me/data-requests", summary="Các yêu cầu dữ liệu của tôi")
def cua_toi(u: NguoiDung) -> list[dict[str, Any]]:
    return du_lieu_ca_nhan.cua_toi(u)


# ----- Quản trị -----


@quan_tri.delete("/staff/{user_id}/mfa", summary="Đặt lại 2FA khi nhân sự mất điện thoại (ghi audit)")
def mfa_reset(
    tasks: BackgroundTasks, user_id: uuid.UUID, ip: IpClient, u: AuthUser = can_vai_tro("ADMIN")
) -> dict[str, bool]:
    result = hai_lop.dat_lai(u, str(user_id), ip)
    tasks.add_task(gui_bu)
    return result


@quan_tri.get("/data-requests", summary="UC-49 Yêu cầu dữ liệu đang chờ xử lý")
def ds_yeu_cau(_: AuthUser = can_vai_tro("ADMIN")) -> list[dict[str, Any]]:
    return du_lieu_ca_nhan.ds_cho_xu_ly()


@quan_tri.post(
    "/data-requests/{id}/process",
    summary="UC-49 Duyệt hoặc từ chối. Duyệt xóa chỉ khi không còn sách mượn, phạt, lệnh in",
)
def xu_ly(
    tasks: BackgroundTasks, id: uuid.UUID, d: s.XuLyYeuCau, ip: IpClient, u: AuthUser = can_vai_tro("ADMIN")
) -> Any:
    result = du_lieu_ca_nhan.xu_ly(u, str(id), d.approve, d.note, ip)
    if d.approve and result and result["kind"] == "DELETE":
        tasks.add_task(du_lieu_ca_nhan.gui_an_danh)
    return result


@quan_tri.post("/readers/{id}/lock", summary="UC-38 Khóa bạn đọc thủ công (ghi lý do vào audit)")
@cung_giao_dich
def khoa(id: uuid.UUID, d: s.KhoaTaiKhoan, ip: IpClient, u: AuthUser = can_vai_tro("LIBRARIAN")) -> Any:
    r = ho_so.khoa_thu_cong(str(id), True)
    ghi_audit(
        actorId=u.id, action="READER_LOCK", targetType="USER", targetId=str(id), after={"reason": d.reason}, ip=ip
    )
    return r


@quan_tri.post("/readers/{id}/unlock", summary="UC-38 Mở khóa bạn đọc thủ công")
@cung_giao_dich
def mo_khoa(id: uuid.UUID, d: s.KhoaTaiKhoan, ip: IpClient, u: AuthUser = can_vai_tro("LIBRARIAN")) -> Any:
    r = ho_so.khoa_thu_cong(str(id), False)
    ghi_audit(
        actorId=u.id, action="READER_UNLOCK", targetType="USER", targetId=str(id), after={"reason": d.reason}, ip=ip
    )
    return r


@quan_tri.get("/readers", summary="UC-32 Tra cứu bạn đọc theo tên, email, mã số SV, mã thẻ")
def tim(q: str = "", _: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2")) -> list[dict[str, Any]]:
    return ho_so.tim_ban_doc(q.strip())


@quan_tri.post("/readers/{id}/cards", status_code=201, summary="Gắn thẻ từ / NFC / mã vạch cho bạn đọc")
@cung_giao_dich
def them_the(id: uuid.UUID, d: s.ThemThe, ip: IpClient, u: AuthUser = can_vai_tro("LIBRARIAN")) -> Any:
    r = ho_so.them_the(str(id), d.card_type, d.card_value)
    ghi_audit(actorId=u.id, action="CARD_ADD", targetType="USER", targetId=str(id), after=r, ip=ip)
    return r


@quan_tri.delete("/cards/{card_id}", summary="Khóa thẻ (mất thẻ)")
@cung_giao_dich
def khoa_the(card_id: uuid.UUID, ip: IpClient, u: AuthUser = can_vai_tro("LIBRARIAN")) -> Any:
    r = ho_so.khoa_the(str(card_id))
    ghi_audit(actorId=u.id, action="CARD_DISABLE", targetType="CARD", targetId=str(card_id), ip=ip)
    return r


@quan_tri.get("/staff", summary="UC-47 Danh sách nhân sự")
def ds_nhan_su(_: AuthUser = can_vai_tro("ADMIN")) -> list[dict[str, Any]]:
    return ho_so.ds_nhan_su()


@quan_tri.put("/staff/{user_id}", summary="UC-47 Gán vai trò, cơ sở, mạng được phép cho nhân sự")
@cung_giao_dich
def dat_nhan_su(user_id: uuid.UUID, d: s.DatNhanSu, ip: IpClient, u: AuthUser = can_vai_tro("ADMIN")) -> Any:
    r = ho_so.dat_nhan_su(str(user_id), d.role, [str(c) for c in d.campus_ids], d.allowed_networks)
    ghi_audit(
        actorId=u.id,
        action="STAFF_SET",
        targetType="USER",
        targetId=str(user_id),
        before=r["before"],
        after=r["after"],
        ip=ip,
    )
    return r["after"]


@quan_tri.delete("/staff/{user_id}", summary="UC-47 Thu hồi quyền nhân sự")
@cung_giao_dich
def xoa_nhan_su(user_id: uuid.UUID, ip: IpClient, u: AuthUser = can_vai_tro("ADMIN")) -> dict[str, bool]:
    ho_so.xoa_nhan_su(str(user_id))
    ghi_audit(actorId=u.id, action="STAFF_REMOVE", targetType="USER", targetId=str(user_id), ip=ip)
    return {"ok": True}


@quan_tri.post("/campuses", status_code=201, summary="Thêm cơ sở")
@cung_giao_dich
def tao_co_so(d: s.TaoCoSo, u: AuthUser = can_vai_tro("ADMIN")) -> Any:
    r = ho_so.tao_co_so(d.code, d.name, d.is_pilot)
    if r:
        ghi_audit(actorId=u.id, action="CAMPUS_CREATE", targetType="CAMPUS", targetId=str(r["id"]), after=r)
    return r


@quan_tri.put("/campuses/{id}/networks", summary="Đặt dải IP Wi-Fi riêng của cơ sở (app tự nhận cơ sở theo dải này)")
@cung_giao_dich
def dat_mang(id: uuid.UUID, d: s.MangCoSo, ip: IpClient, u: AuthUser = can_vai_tro("ADMIN")) -> Any:
    r = ho_so.dat_mang_co_so(str(id), d.cidrs)
    ghi_audit(
        actorId=u.id,
        action="CAMPUS_NETWORK_SET",
        targetType="CAMPUS",
        targetId=str(id),
        after={"cidrs": r["self_service_networks"]},
        ip=ip,
    )
    return r
