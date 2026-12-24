"""SQ-02 (tự mượn), UC-05, 06, 07, 31.

Khi tích hợp phần mềm thư viện (ILS_MODE khác NONE): phần mềm quyết định cho mượn, hạn trả, phí;
BE 1 gọi nó trước rồi ghi bản sao. Mượn / trả tại quầy làm trên phần mềm thư viện, không qua BE 1.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import Connection

from app.core.audit import ghi_audit
from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.config import settings
from app.core.db import db
from app.core.dong_y import kiem_tra_dong_y
from app.core.loi import AppError, khong_co_quyen, khong_tim_thay
from app.core.mang import xac_dinh_co_so
from app.core.thoi_gian import bay_gio, ngay_vn, to_ymd
from app.dinh_danh.data.nguoi_dung_repo import repo as users
from app.thu_vien.data import thu_vien_repo as repo
from app.thu_vien.data.tich_hop import thu_vien_ngoai
from app.thu_vien.domain import dat_truoc
from app.thu_vien.domain.quy_tac_muon import (
    THONG_DIEP,
    DuKienMuon,
    han_moi_khi_gia_han,
    han_tra,
    kiem_tra_gia_han,
    kiem_tra_muon,
    tinh_phat_tre,
)

log = logging.getLogger("muon_tra")

THONG_DIEP_GIA_HAN = {
    "OVERDUE": "Sách đã quá hạn, không gia hạn được",
    "MAX_RENEWALS": "Đã hết số lần gia hạn",
    "HAS_RESERVATION": "Sách đang có người đặt trước, không gia hạn được",
    "ALREADY_RETURNED": "Sách đã trả",
}


def ils_khong_phan_hoi() -> AppError:
    return AppError(503, "ILS_UNAVAILABLE", "Phần mềm thư viện đang không phản hồi, vui lòng mượn/trả tại quầy")


@dataclass
class YeuCauMuon:
    user_id: str
    barcode: str
    campus_id: Any
    channel: str  # APP_SELF, COUNTER, COUNTER_OFFLINE
    handled_by: str | None = None
    client_txn_id: str | None = None
    at: datetime | None = None  # thời điểm mượn thực tế (đồng bộ offline)
    bo_qua_dieu_kien: bool = False  # offline: quầy đã cho mượn; tích hợp: phần mềm đã duyệt
    due_date: str | None = None  # hạn do phần mềm thư viện quyết định
    dong_bo_ngoai: bool = False  # bản sao từ phần mềm thư viện: đóng lượt mượn cũ còn treo
    external_ref: str | None = None  # mã giao dịch bên phần mềm thư viện


def tich_hop() -> bool:
    return thu_vien_ngoai().mode != "NONE"


def ma_ban_doc_ngoai(user_id: Any) -> str:
    """Mã bạn đọc gửi sang phần mềm thư viện (mã số SV, hoặc mã thẻ khi SIP2_PATRON_ID_FIELD=card)."""
    if settings.ILS_MODE != "CUSTOM" and settings.SIP2_PATRON_ID_FIELD == "card":
        r = db.one(
            "SELECT card_value AS v FROM card_mapping WHERE user_id = :u AND active ORDER BY created_at LIMIT 1",
            {"u": user_id},
        )
    else:
        r = db.one("SELECT student_code AS v FROM app_user WHERE id = :u", {"u": user_id})
    if not r or not r["v"]:
        raise AppError(
            422, "NO_PATRON_ID", "Tài khoản chưa có mã bạn đọc trong phần mềm thư viện, vui lòng liên hệ thủ thư"
        )
    return r["v"]


def _dam_bao_ban_sach(barcode: str, campus_id: Any) -> None:
    """Bản sách chưa có trong bản sao thì lấy từ phần mềm thư viện và tạo bản ghi tối thiểu."""
    if db.one("SELECT 1 FROM copy WHERE barcode = :b", {"b": barcode}):
        return
    try:
        info = thu_vien_ngoai().ban_sach(barcode)
    except Exception:
        raise ils_khong_phan_hoi()
    if not info.found:
        raise AppError(404, "COPY_NOT_FOUND", "Không tìm thấy sách với mã vạch này")
    with db.tx() as c:
        t = db.one(
            "INSERT INTO title (name, material_type) VALUES (:n, 'BOOK') RETURNING id",
            {"n": info.title_name or barcode},
            c,
        )
        assert t
        db.exec(
            "INSERT INTO copy (title_id, barcode, campus_id) VALUES (:t, :b, :c) ON CONFLICT (barcode) DO NOTHING",
            {"t": t["id"], "b": barcode, "c": campus_id},
            c,
        )


def _can_dong_y(user_id: Any) -> None:
    with db.session() as s:
        kiem_tra_dong_y(s, user_id)


def muon(y: YeuCauMuon) -> dict[str, Any]:
    with db.tx() as c:
        return muon_trong_tx(c, y)


def muon_trong_tx(c: Connection, y: YeuCauMuon) -> dict[str, Any]:
    at = y.at or bay_gio()
    ngay = ngay_vn(at)
    # Khóa bạn đọc để hai yêu cầu song song không vượt số cuốn tối đa
    user = db.one("SELECT id, user_group, status FROM app_user WHERE id = :u FOR UPDATE", {"u": y.user_id}, c)
    if not user:
        raise khong_tim_thay("bạn đọc")
    copy = repo.khoa_ban_sach(c, y.barcode)
    if not copy:
        raise AppError(404, "COPY_NOT_FOUND", "Không tìm thấy sách với mã vạch này")

    policy = repo.chinh_sach(c, user["user_group"], copy["material_type"], ngay)
    st = repo.tinh_trang_ban_doc(c, y.user_id, ngay)
    giu = repo.dat_truoc_dang_giu(c, copy["id"]) if copy["status"] == "ON_HOLD" else None

    if not y.bo_qua_dieu_kien:
        ly_do = kiem_tra_muon(
            DuKienMuon(
                user_status=user["status"],
                policy=policy,
                open_loans=st["open"],
                overdue_loans=st["overdue"],
                unpaid_fines=st["unpaid"],
                block_on_unpaid_fines=settings.BLOCK_BORROW_ON_UNPAID_FINES,
                copy_status=copy["status"],
                copy_campus_id=str(copy["campus_id"]),
                campus_id=str(y.campus_id),
                held_for_user_id=str(giu["user_id"]) if giu else None,
                user_id=str(y.user_id),
            )
        )
        if ly_do:
            status = 409 if {"WRONG_CAMPUS", "COPY_NOT_AVAILABLE", "RESERVED_FOR_OTHER"} & set(ly_do) else 422
            raise AppError(status, ly_do[0], THONG_DIEP[ly_do[0]], {"reasons": ly_do})
    if not policy:
        raise AppError(422, "NO_POLICY", THONG_DIEP["NO_POLICY"])
    open_ = repo.loan_mo_theo_ban_sach(c, copy["id"])
    if open_ and y.dong_bo_ngoai:
        # Phần mềm thư viện đã cho mượn nên lượt mượn cũ trên bản sao là dữ liệu cũ (đã trả ở quầy)
        db.exec("UPDATE loan SET returned_at = :at WHERE id = :id", {"id": open_["id"], "at": at}, c)
    elif open_:
        raise AppError(409, "COPY_ON_LOAN", "Cuốn sách đang được người khác mượn")

    loan = repo.tao_loan(
        c,
        copy_id=copy["id"],
        user_id=y.user_id,
        policy_id=policy["id"],
        campus_id=y.campus_id,
        due_date=y.due_date or han_tra(ngay, policy),
        channel=y.channel,
        client_txn_id=y.client_txn_id,
        handled_by=y.handled_by,
        borrowed_at=at,
        external_ref=y.external_ref,
    )
    repo.dat_trang_thai_ban_sach(c, copy["id"], "ON_LOAN")
    if giu and str(giu["user_id"]) == str(y.user_id):
        db.exec("UPDATE reservation SET status = 'FULFILLED' WHERE id = :id", {"id": giu["id"]}, c)
    return {"loan": loan, "title_name": copy["title_name"], "barcode": copy["barcode"]}


def tu_muon(u: AuthUser, barcode: str, campus_id_app: str | None, ip: str) -> dict[str, Any]:
    """Tự mượn bằng app (UC-05). Chỉ nhận từ mạng thư viện để chặn quét mã vạch trên ảnh chụp."""
    campus_id = xac_dinh_co_so(db, ip, campus_id_app)
    _can_dong_y(u.id)
    if not tich_hop():
        return muon(YeuCauMuon(user_id=u.id, barcode=barcode, campus_id=campus_id, channel="APP_SELF"))

    ils = thu_vien_ngoai()
    patron = ma_ban_doc_ngoai(u.id)
    user = db.one("SELECT status FROM app_user WHERE id = :u", {"u": u.id})
    if not user or user["status"] != "ACTIVE":
        raise AppError(403, "ACCOUNT_INACTIVE", "Tài khoản không được phép mượn")
    _dam_bao_ban_sach(barcode, campus_id)
    try:
        kq = ils.muon(patron, barcode)
    except Exception:
        raise ils_khong_phan_hoi()
    if not kq.ok:
        raise AppError(
            422, "ILS_REJECTED", kq.message or "Phần mềm thư viện không cho mượn cuốn này", {"source": ils.mode}
        )
    try:
        return muon(
            YeuCauMuon(
                user_id=u.id,
                barcode=barcode,
                campus_id=campus_id,
                channel="APP_SELF",
                bo_qua_dieu_kien=True,
                due_date=kq.due_date,
                dong_bo_ngoai=True,
                external_ref=kq.external_ref,
            )
        )
    except Exception:
        # Bù trừ: đã mượn bên phần mềm thư viện mà không ghi được bản sao thì trả lại bên đó
        try:
            ils.tra(barcode)
        except Exception:
            pass
        raise


def muon_tai_quay(staff: AuthUser, ma_ban_doc: str, barcode: str, campus_id: str) -> dict[str, Any]:
    """Mượn tại quầy (UC-31): thủ thư quét thẻ / mã số SV và mã vạch."""
    if not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    reader = users.theo_ma_so_hoac_the(ma_ban_doc)
    if not reader:
        raise AppError(404, "READER_NOT_FOUND", "Không tìm thấy bạn đọc")
    _can_dong_y(reader.id)
    return muon(
        YeuCauMuon(user_id=str(reader.id), barcode=barcode, campus_id=campus_id, channel="COUNTER", handled_by=staff.id)
    )


def tra_trong_tx(
    c: Connection,
    *,
    barcode: str,
    campus_id: Any,
    chi_cho_nguoi_muon: str | None = None,
    at: datetime | None = None,
    bo_qua_phat: bool = False,
) -> dict[str, Any]:
    """Trả sách. Tính phạt trễ hạn, giải phóng bản sách hoặc giữ cho người đặt trước.
    chi_cho_nguoi_muon: tự trả qua app thì chỉ trả được sách của chính mình."""
    at = at or bay_gio()
    copy = repo.khoa_ban_sach(c, barcode)
    if not copy:
        raise AppError(404, "COPY_NOT_FOUND", "Không tìm thấy sách với mã vạch này")
    loan = repo.loan_mo_theo_ban_sach(c, copy["id"])
    if not loan:
        raise AppError(409, "NO_OPEN_LOAN", "Cuốn sách này không có lượt mượn đang mở")
    if chi_cho_nguoi_muon and str(loan["user_id"]) != str(chi_cho_nguoi_muon):
        raise AppError(403, "NOT_YOUR_LOAN", "Sách này không do bạn mượn")
    # Giai đoạn 1: trả đúng cơ sở mượn
    if str(copy["campus_id"]) != str(campus_id):
        raise AppError(409, "WRONG_CAMPUS", "Vui lòng trả sách tại cơ sở đã mượn")

    policy = repo.chinh_sach_theo_id(c, loan["policy_id"])
    assert policy
    # Tích hợp: phí phạt do phần mềm thư viện tính, BE 1 đồng bộ về (phat.dong_bo_phi)
    phat = (
        {"so_tien": 0, "so_ngay_tre": 0}
        if bo_qua_phat
        else tinh_phat_tre(to_ymd(loan["due_date"]), ngay_vn(at), policy["fine_per_day"])
    )
    if phat["so_tien"] > 0:
        repo.ghi_phat_tre(c, loan["id"], loan["user_id"], phat["so_tien"])

    db.exec(
        "UPDATE loan SET returned_at = :at, return_campus_id = :c WHERE id = :id",
        {"id": loan["id"], "at": at, "c": campus_id},
        c,
    )
    giu = dat_truoc.giu_cho_nguoi_ke_tiep(c, copy["id"], copy["title_id"], copy["campus_id"])
    if not giu:
        repo.dat_trang_thai_ban_sach(c, copy["id"], "AVAILABLE")
    return {
        "loan_id": loan["id"],
        "returned_at": at,
        "days_late": phat["so_ngay_tre"],
        "fine_amount": phat["so_tien"],
        "held_for_reservation": giu is not None,
    }


def tu_tra(u: AuthUser, barcode: str, campus_id_app: str | None, ip: str) -> dict[str, Any]:
    campus_id = xac_dinh_co_so(db, ip, campus_id_app)
    if not tich_hop():
        with db.tx() as c:
            return tra_trong_tx(c, barcode=barcode, campus_id=campus_id, chi_cho_nguoi_muon=u.id)
    loan = db.one(
        "SELECT l.user_id, c.campus_id FROM loan l JOIN copy c ON c.id = l.copy_id "
        "WHERE c.barcode = :b AND l.returned_at IS NULL",
        {"b": barcode},
    )
    if not loan:
        raise AppError(409, "NO_OPEN_LOAN", "Cuốn sách này không có lượt mượn đang mở")
    if str(loan["user_id"]) != u.id:
        raise AppError(403, "NOT_YOUR_LOAN", "Sách này không do bạn mượn")
    if str(loan["campus_id"]) != str(campus_id):
        raise AppError(409, "WRONG_CAMPUS", "Vui lòng trả sách tại cơ sở đã mượn")
    try:
        kq = thu_vien_ngoai().tra(barcode)
    except Exception:
        raise ils_khong_phan_hoi()
    if not kq.ok:
        raise AppError(422, "ILS_REJECTED", kq.message or "Phần mềm thư viện không nhận trả, vui lòng trả tại quầy")
    with db.tx() as c:
        return tra_trong_tx(c, barcode=barcode, campus_id=campus_id, chi_cho_nguoi_muon=u.id, bo_qua_phat=True)


def tra_tai_quay(staff: AuthUser, barcode: str, campus_id: str) -> dict[str, Any]:
    if not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    with db.tx() as c:
        return tra_trong_tx(c, barcode=barcode, campus_id=campus_id)


def gia_han(u: AuthUser, loan_id: str) -> dict[str, Any] | None:
    """UC-07: gia hạn trên app."""
    if tich_hop():
        return _gia_han_qua_ngoai(u, loan_id)
    with db.tx() as c:
        loan = repo.loan_theo_id(c, loan_id, for_update=True)
        if not loan or str(loan["user_id"]) != u.id:
            raise khong_tim_thay("lượt mượn")
        policy = repo.chinh_sach_theo_id(c, loan["policy_id"])
        assert policy
        copy = db.one("SELECT title_id FROM copy WHERE id = :id", {"id": loan["copy_id"]}, c)
        assert copy
        dt = db.one(
            "SELECT 1 FROM reservation WHERE title_id = :t AND status = 'WAITING' LIMIT 1", {"t": copy["title_id"]}, c
        )
        ly_do = kiem_tra_gia_han(
            hom_nay=ngay_vn(),
            han_tra=to_ymd(loan["due_date"]),
            da_tra=bool(loan["returned_at"]),
            so_lan_gia_han=loan["renew_count"],
            policy=policy,
            co_nguoi_dat_truoc=dt is not None,
        )
        if ly_do:
            raise AppError(422, f"RENEW_{ly_do}", THONG_DIEP_GIA_HAN[ly_do])
        due = han_moi_khi_gia_han(to_ymd(loan["due_date"]), policy)
        return db.one(
            "UPDATE loan SET due_date = :d, renew_count = renew_count + 1 WHERE id = :id RETURNING *",
            {"id": loan_id, "d": due},
            c,
        )


def _gia_han_qua_ngoai(u: AuthUser, loan_id: str) -> dict[str, Any] | None:
    loan = db.one("SELECT l.*, c.barcode FROM loan l JOIN copy c ON c.id = l.copy_id WHERE l.id = :id", {"id": loan_id})
    if not loan or str(loan["user_id"]) != u.id:
        raise khong_tim_thay("lượt mượn")
    if loan["returned_at"]:
        raise AppError(422, "RENEW_ALREADY_RETURNED", THONG_DIEP_GIA_HAN["ALREADY_RETURNED"])
    patron = ma_ban_doc_ngoai(u.id)
    try:
        kq = thu_vien_ngoai().gia_han(patron, loan["barcode"])
    except Exception:
        raise ils_khong_phan_hoi()
    if not kq.ok:
        raise AppError(422, "ILS_REJECTED", kq.message or "Phần mềm thư viện không cho gia hạn")
    sql = (
        "UPDATE loan SET due_date = COALESCE(CAST(:d AS date), due_date), renew_count = renew_count + 1 "
        "WHERE id = :id RETURNING *"
    )
    params = {"id": loan_id, "d": kq.due_date}
    for attempt in range(2):
        try:
            return db.one(sql, params)
        except Exception as e:
            if attempt == 0:
                log.warning("Cập nhật DB sau gia hạn ILS thất bại (thử lại): %s", e)
                continue
            log.error("Không đồng bộ được hạn trả mới %s sau gia hạn ILS cho loan %s: %s", kq.due_date, loan_id, e)
            try:
                ghi_audit(actorId=u.id, action="ILS_RENEW_SYNC_FAILED", targetType="LOAN", targetId=str(loan_id))
            except Exception:
                pass
            raise AppError(
                503,
                "ILS_SYNC_FAILED",
                "Phần mềm thư viện đã gia hạn nhưng chưa cập nhật được bản sao, vui lòng thử tải lại sau",
            ) from e
    return None


def cua_toi(u: AuthUser, chi_dang_muon: bool, due_within: int | None) -> list[dict[str, Any]]:
    return repo.loan_cua_toi(u.id, chi_dang_muon, due_within)


def ds_tai_co_so(staff: AuthUser, campus_id: str, loc: str, user_id: str | None) -> list[dict[str, Any]]:
    """Thủ thư xem lượt mượn tại cơ sở mình."""
    if not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    return db.many(
        """SELECT l.*, c.barcode, t.name AS title_name, u.full_name, u.student_code
           FROM loan l JOIN copy c ON c.id = l.copy_id JOIN title t ON t.id = c.title_id JOIN app_user u ON u.id = l.user_id
           WHERE l.borrow_campus_id = :c
             AND (:loc = 'all' OR l.returned_at IS NULL)
             AND (:loc <> 'overdue' OR l.due_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
             AND (CAST(:u AS uuid) IS NULL OR l.user_id = CAST(:u AS uuid))
           ORDER BY l.due_date LIMIT 500""",
        {"c": campus_id, "loc": loc, "u": user_id},
    )
