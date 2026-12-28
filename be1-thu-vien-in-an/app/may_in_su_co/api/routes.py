"""API phần 04: nhả lệnh tại máy in bằng QR, chế độ sự cố; cổng sự kiện máy in (BE 2 chuyển về)."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request

from app.core.bao_mat import AuthUser, IpClient, NguoiDung, can_vai_tro, dich_vu
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.dong_y import yeu_cau_dong_y
from app.in_an.domain import lenh_in
from app.may_in_su_co.api import schemas as s
from app.may_in_su_co.domain import nha_lenh, su_co

router = APIRouter(tags=["04 Máy in, sự cố"])
quan_tri = APIRouter(prefix="/admin", tags=["04 Máy in, sự cố – quản trị"])
noi_bo = APIRouter(prefix="/internal", tags=["Nội bộ BE 2"], dependencies=[Depends(dich_vu)])


@router.post(
    "/print-jobs/release", summary="UC-14 Nhả lệnh bằng cách quét QR cố định dán trên máy in. Chỉ nhận từ mạng thư viện"
)
def nha_tai_may(
    d: s.NhaTaiMay, ip: IpClient, req: Request, u: AuthUser = Depends(yeu_cau_dong_y), key: IdemKey = None
) -> Any:
    ids = [str(x) for x in d.job_ids] if d.job_ids else None
    return chay_mot_lan(req, u.id, key, lambda: nha_lenh.nha_tai_may(u, d.printer_qr, ids, ip))


@router.get("/incidents/active", summary="Chế độ sự cố đang bật tại cơ sở (app hiển thị banner)")
def dang_bat(campus_id: uuid.UUID, _: NguoiDung) -> dict[str, Any] | None:
    return su_co.dang_bat(str(campus_id))


@quan_tri.post("/incidents", status_code=201, summary="UC-45 Bật chế độ in miễn phí khi sự cố (tự tắt sau 1 giờ)")
def bat(d: s.BatSuCo, ip: IpClient, u: AuthUser = can_vai_tro("ADMIN")) -> dict[str, Any]:
    return su_co.bat_dau(
        u, d.scope, d.reason, str(d.campus_id) if d.campus_id else None, d.per_user_sheet_limit, d.duration_hours, ip
    )


@quan_tri.post("/incidents/{id}/end", status_code=201, summary="UC-45 Tắt chế độ sự cố")
def tat(id: uuid.UUID, ip: IpClient, u: AuthUser = can_vai_tro("ADMIN")) -> dict[str, Any]:
    return su_co.ket_thuc(u, str(id), ip)


@quan_tri.get("/incidents", summary="Lịch sử các đợt sự cố, số tờ và thất thu")
def ds(
    campus_id: uuid.UUID | None = None, u: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2", "ACCOUNTANT")
) -> list[dict[str, Any]]:
    return su_co.ds(u, str(campus_id) if campus_id else None)


@quan_tri.get("/incidents/{id}/report", summary="Báo cáo thất thu của một đợt sự cố")
def bao_cao(id: uuid.UUID, u: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2", "ACCOUNTANT")) -> dict[str, Any]:
    return su_co.bao_cao(u, str(id))


@noi_bo.post(
    "/print-jobs/events",
    summary="Sự kiện in từ agent (qua BE 2). Chống trùng theo event_id; DONE/JAM thì chốt lệnh và quyết toán",
)
def su_kien(d: s.GuiSuKien) -> dict[str, Any]:
    return lenh_in.ghi_su_kien([e.model_dump() for e in d.events])
