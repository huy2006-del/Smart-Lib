"""API Bảng giá & Báo giá in (TV2 sở hữu — bản chạy thật trên DB khớp hợp đồng BE 1, UC-12 & UC-40)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError

from app.bang_gia_so_cai.domain import tinh_gia
from app.core.bao_mat import AuthUser, IpClient, can_vai_tro, dich_vu
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError
from app.core.thoi_gian import bay_gio, cong_phut
from app.ho_tro_van_hanh.domain.audit_service import ghi_nhat_ky

router = APIRouter(prefix="/prices", tags=["01 Bảng giá & Báo giá (TV2)"])


class BaoGiaReq(BaseModel):
    userId: uuid.UUID
    userGroup: Literal["STUDENT", "LECTURER", "STAFF"]
    paperSize: Literal["A4", "A3"]
    color: Literal["BW", "COLOR"]
    duplex: bool
    freeSheets: int = Field(default=0, ge=0)
    paidSheets: int = Field(ge=0)


class QuyTacGiaReq(BaseModel):
    readerGroup: Literal["STUDENT", "LECTURER", "STAFF"]
    paperSize: Literal["A4", "A3"]
    color: bool
    sides: Literal[1, 2]
    unitPrice: int = Field(ge=0)


class TaoBangGiaReq(BaseModel):
    version: str = Field(min_length=1, max_length=100)
    validFrom: datetime
    validTo: datetime | None = None
    rules: list[QuyTacGiaReq] = Field(default_factory=list)


class CapNhatBangGiaReq(BaseModel):
    validFrom: datetime | None = None
    validTo: datetime | None = None
    rules: list[QuyTacGiaReq] | None = None


def _pg_code(err: IntegrityError) -> str | None:
    orig = getattr(err, "orig", None)
    if orig is None:
        return None
    return getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)


def _pg_constraint(err: IntegrityError) -> str | None:
    diag = getattr(getattr(err, "orig", None), "diag", None)
    return getattr(diag, "constraint_name", None)


def _xu_ly_loi_rang_buoc(err: IntegrityError) -> None:
    code = _pg_code(err)
    constraint = _pg_constraint(err)
    if code == "23P01":
        raise AppError(
            409,
            "PRICE_TABLE_OVERLAP",
            "Khoảng thời gian hiệu lực bảng giá bị chồng lấn với bảng giá khác",
        )
    if code == "23505":
        if constraint == "uq_price_rule_combo":
            raise AppError(
                409,
                "PRICE_RULE_DUPLICATE",
                "Quy tắc giá bị trùng tổ hợp nhóm bạn đọc, khổ giấy, màu và số mặt",
            )
        raise AppError(409, "PRICE_TABLE_VERSION_EXISTS", "Phiên bản bảng giá đã tồn tại")
    if code in ("23503", "23001"):
        raise AppError(
            409,
            "PRICE_TABLE_IN_USE",
            "Bảng giá đang được tham chiếu bởi báo giá, không thể xóa hoặc gỡ quy tắc đang dùng",
        )
    raise err


def _lay_rules(table_id: str) -> list[dict[str, Any]]:
    return db.many(
        """SELECT id::text AS id, reader_group AS "readerGroup", paper_size AS "paperSize",
                  color, sides, unit_price AS "unitPrice"
           FROM price_rule
           WHERE table_id = CAST(:tid AS uuid)
           ORDER BY reader_group, paper_size, color, sides""",
        {"tid": table_id},
    )


def _lay_bang_gia_day_du(table_id: str) -> dict[str, Any] | None:
    tbl = db.one(
        """SELECT id::text AS id, version, valid_from AS "validFrom", valid_to AS "validTo"
           FROM price_table
           WHERE id = CAST(:tid AS uuid)""",
        {"tid": table_id},
    )
    if tbl is None:
        return None
    tbl["rules"] = _lay_rules(table_id)
    return tbl


@router.post(
    "/quote",
    dependencies=[Depends(dich_vu)],
    summary="UC-12 Báo giá lệnh in & lưu price_snapshot (khớp 100% BE 1 http.py)",
)
def bao_gia(body: BaoGiaReq) -> dict[str, Any]:
    color_bool = body.color == "COLOR"
    sides = 2 if body.duplex else 1
    rule = db.one(
        """SELECT r.id::text AS rule_id, r.unit_price
           FROM price_rule r
           JOIN price_table t ON t.id = r.table_id
           WHERE t.valid_from <= NOW()
             AND (t.valid_to IS NULL OR t.valid_to > NOW())
             AND r.reader_group = :grp
             AND r.paper_size = :sz
             AND r.color = :col
             AND r.sides = :sides
           ORDER BY t.valid_from DESC
           LIMIT 1""",
        {
            "grp": body.userGroup,
            "sz": body.paperSize,
            "col": color_bool,
            "sides": sides,
        },
    )
    if rule is None:
        return tinh_gia.tao_bao_gia(
            user_id=str(body.userId),
            user_group=body.userGroup,
            paper_size=body.paperSize,
            color=body.color,
            duplex=body.duplex,
            paid_sheets=body.paidSheets,
            free_sheets=body.freeSheets,
        )

    unit_price = int(rule["unit_price"])
    billable_sheets = max(0, body.paidSheets - body.freeSheets)
    total = unit_price * billable_sheets
    expire_minutes = int(getattr(settings, "QUOTE_EXPIRE_MINUTES", settings.PRINT_QUOTE_TTL_MINUTES))
    expires_at = cong_phut(bay_gio(), expire_minutes)
    snap_id = str(uuid.uuid4())

    db.exec(
        """INSERT INTO price_snapshot (id, rule_id, user_id, amount, billable_sheets, expires_at)
           VALUES (CAST(:id AS uuid), CAST(:rule_id AS uuid), CAST(:user_id AS uuid), :amount, :sheets, :exp)""",
        {
            "id": snap_id,
            "rule_id": rule["rule_id"],
            "user_id": str(body.userId),
            "amount": total,
            "sheets": billable_sheets,
            "exp": expires_at,
        },
    )
    return {
        "priceSnapshotId": snap_id,
        "snapshotId": snap_id,
        "userId": str(body.userId),
        "unitPrice": unit_price,
        "total": total,
        "amount": total,
        "billableSheets": billable_sheets,
        "freeSheets": body.freeSheets,
        "paidSheets": body.paidSheets,
        "expiresAt": expires_at.isoformat(),
    }


@router.get("/tables", summary="Xem các phiên bản bảng giá và quy tắc giá đang áp dụng")
def danh_sach_bang_gia(active_only: bool = False) -> list[dict[str, Any]]:
    where_clause = "WHERE valid_from <= NOW() AND (valid_to IS NULL OR valid_to > NOW())" if active_only else ""
    tables = db.many(
        f"""SELECT id::text AS id, version, valid_from AS "validFrom", valid_to AS "validTo"
           FROM price_table {where_clause} ORDER BY valid_from DESC"""
    )
    for t in tables:
        t["rules"] = _lay_rules(t["id"])
    return tables


@router.get("/tables/{table_id}", summary="UC-40 Xem chi tiết một bảng giá và các quy tắc giá")
def chi_tiet_bang_gia(table_id: uuid.UUID) -> dict[str, Any]:
    tbl = _lay_bang_gia_day_du(str(table_id))
    if tbl is None:
        raise AppError(404, "PRICE_TABLE_NOT_FOUND", "Không tìm thấy bảng giá")
    return tbl


@router.post(
    "/tables",
    status_code=201,
    summary="UC-40 Tạo bảng giá mới chống chồng ngày (ADMIN / ACCOUNTANT + 2FA)",
)
def tao_bang_gia(
    body: TaoBangGiaReq,
    req: Request,
    ip: IpClient,
    user: AuthUser = can_vai_tro("ADMIN", "ACCOUNTANT"),
) -> dict[str, Any]:
    tinh_gia.kiem_tra_khoang_hieu_luc(body.validFrom, body.validTo)
    rules_dicts = [r.model_dump() for r in body.rules]
    tinh_gia.kiem_tra_trung_quy_tac(rules_dicts)

    table_id = str(uuid.uuid4())
    try:
        with db.atomic():
            db.exec(
                """INSERT INTO price_table (id, version, valid_from, valid_to)
                   VALUES (CAST(:id AS uuid), :ver, :vf, :vt)""",
                {
                    "id": table_id,
                    "ver": body.version.strip(),
                    "vf": body.validFrom,
                    "vt": body.validTo,
                },
            )
            for r in rules_dicts:
                db.exec(
                    """INSERT INTO price_rule (table_id, reader_group, paper_size, color, sides, unit_price)
                       VALUES (CAST(:tid AS uuid), :grp, :sz, :col, :sides, :unit)""",
                    {
                        "tid": table_id,
                        "grp": r["readerGroup"],
                        "sz": r["paperSize"],
                        "col": r["color"],
                        "sides": r["sides"],
                        "unit": r["unitPrice"],
                    },
                )
            created = _lay_bang_gia_day_du(table_id)
            assert created is not None
            ghi_nhat_ky(
                action="PRICE_TABLE_CREATED",
                staff_id=user.id,
                target_type="PRICE_TABLE",
                target_id=table_id,
                after=created,
                ip=ip,
                request_id=getattr(req.state, "request_id", None),
            )
            return created
    except IntegrityError as err:
        _xu_ly_loi_rang_buoc(err)
        raise


@router.patch(
    "/tables/{table_id}",
    summary="UC-40 Cập nhật thời hạn hoặc quy tắc bảng giá chống chồng ngày (ADMIN / ACCOUNTANT + 2FA)",
)
def cap_nhat_bang_gia(
    table_id: uuid.UUID,
    body: CapNhatBangGiaReq,
    req: Request,
    ip: IpClient,
    user: AuthUser = can_vai_tro("ADMIN", "ACCOUNTANT"),
) -> dict[str, Any]:
    tid = str(table_id)
    rules_dicts = [r.model_dump() for r in body.rules] if body.rules is not None else None
    if rules_dicts is not None:
        tinh_gia.kiem_tra_trung_quy_tac(rules_dicts)

    try:
        with db.atomic():
            existing = db.one(
                """SELECT id::text AS id, version, valid_from AS "validFrom", valid_to AS "validTo"
                   FROM price_table
                   WHERE id = CAST(:tid AS uuid)
                   FOR UPDATE""",
                {"tid": tid},
            )
            if existing is None:
                raise AppError(404, "PRICE_TABLE_NOT_FOUND", "Không tìm thấy bảng giá")

            before = {**existing, "rules": _lay_rules(tid)}
            new_vf = (
                body.validFrom
                if ("validFrom" in body.model_fields_set and body.validFrom is not None)
                else existing["validFrom"]
            )
            new_vt = body.validTo if "validTo" in body.model_fields_set else existing["validTo"]
            tinh_gia.kiem_tra_khoang_hieu_luc(new_vf, new_vt)

            db.exec(
                """UPDATE price_table
                   SET valid_from = :vf, valid_to = :vt
                   WHERE id = CAST(:tid AS uuid)""",
                {"tid": tid, "vf": new_vf, "vt": new_vt},
            )

            if rules_dicts is not None:
                keep_keys = {(r["readerGroup"], r["paperSize"], r["color"], r["sides"]) for r in rules_dicts}
                for old_r in before["rules"]:
                    old_key = (old_r["readerGroup"], old_r["paperSize"], old_r["color"], old_r["sides"])
                    if old_key not in keep_keys:
                        db.exec("DELETE FROM price_rule WHERE id = CAST(:rid AS uuid)", {"rid": old_r["id"]})

                for r in rules_dicts:
                    db.exec(
                        """INSERT INTO price_rule (table_id, reader_group, paper_size, color, sides, unit_price)
                           VALUES (CAST(:tid AS uuid), :grp, :sz, :col, :sides, :unit)
                           ON CONFLICT (table_id, reader_group, paper_size, color, sides)
                           DO UPDATE SET unit_price = EXCLUDED.unit_price""",
                        {
                            "tid": tid,
                            "grp": r["readerGroup"],
                            "sz": r["paperSize"],
                            "col": r["color"],
                            "sides": r["sides"],
                            "unit": r["unitPrice"],
                        },
                    )

            updated = _lay_bang_gia_day_du(tid)
            assert updated is not None
            ghi_nhat_ky(
                action="PRICE_TABLE_UPDATED",
                staff_id=user.id,
                target_type="PRICE_TABLE",
                target_id=tid,
                before=before,
                after=updated,
                ip=ip,
                request_id=getattr(req.state, "request_id", None),
            )
            return updated
    except IntegrityError as err:
        _xu_ly_loi_rang_buoc(err)
        raise


@router.delete(
    "/tables/{table_id}",
    status_code=204,
    summary="UC-40 Xóa bảng giá chưa sử dụng (ADMIN / ACCOUNTANT + 2FA)",
)
def xoa_bang_gia(
    table_id: uuid.UUID,
    req: Request,
    ip: IpClient,
    user: AuthUser = can_vai_tro("ADMIN", "ACCOUNTANT"),
) -> Response:
    tid = str(table_id)
    try:
        with db.atomic():
            existing = db.one(
                """SELECT id::text AS id, version, valid_from AS "validFrom", valid_to AS "validTo"
                   FROM price_table
                   WHERE id = CAST(:tid AS uuid)
                   FOR UPDATE""",
                {"tid": tid},
            )
            if existing is None:
                raise AppError(404, "PRICE_TABLE_NOT_FOUND", "Không tìm thấy bảng giá")

            before = {**existing, "rules": _lay_rules(tid)}
            db.exec("DELETE FROM price_rule WHERE table_id = CAST(:tid AS uuid)", {"tid": tid})
            db.exec("DELETE FROM price_table WHERE id = CAST(:tid AS uuid)", {"tid": tid})
            ghi_nhat_ky(
                action="PRICE_TABLE_DELETED",
                staff_id=user.id,
                target_type="PRICE_TABLE",
                target_id=tid,
                before=before,
                ip=ip,
                request_id=getattr(req.state, "request_id", None),
            )
    except IntegrityError as err:
        _xu_ly_loi_rang_buoc(err)
        raise
    return Response(status_code=204)
