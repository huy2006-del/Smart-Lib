"""API Bảng giá & Báo giá in (TV2 sở hữu — bản chạy thật trên DB khớp hợp đồng BE 1)."""

from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.bang_gia_so_cai.domain import tinh_gia
from app.core.bao_mat import dich_vu
from app.core.db import db

router = APIRouter(prefix="/prices", tags=["01 Bảng giá & Báo giá (TV2)"])


class BaoGiaReq(BaseModel):
    userId: uuid.UUID
    userGroup: Literal["STUDENT", "LECTURER", "STAFF"]
    paperSize: Literal["A4", "A3"]
    color: Literal["BW", "COLOR"]
    duplex: bool
    freeSheets: int = Field(default=0, ge=0)
    paidSheets: int = Field(ge=0)


@router.post(
    "/quote",
    dependencies=[Depends(dich_vu)],
    summary="UC-12 Báo giá lệnh in & lưu price_snapshot (khớp 100% BE 1 http.py)",
)
def bao_gia(body: BaoGiaReq) -> dict[str, Any]:
    return tinh_gia.tao_bao_gia(
        user_id=str(body.userId),
        user_group=body.userGroup,
        paper_size=body.paperSize,
        color=body.color,
        duplex=body.duplex,
        paid_sheets=body.paidSheets,
        free_sheets=body.freeSheets,
    )


@router.get("/tables", summary="Xem các phiên bản bảng giá và quy tắc giá đang áp dụng")
def danh_sach_bang_gia(active_only: bool = False) -> list[dict[str, Any]]:
    where_clause = (
        "WHERE valid_from <= NOW() AND (valid_to IS NULL OR valid_to >= NOW())"
        if active_only
        else ""
    )
    tables = db.many(
        f"""SELECT id::text AS id, version, valid_from AS validFrom, valid_to AS validTo
           FROM price_table {where_clause} ORDER BY valid_from DESC"""
    )
    for t in tables:
        t["rules"] = db.many(
            """SELECT id::text AS id, reader_group AS readerGroup, paper_size AS paperSize,
                      color, sides, unit_price AS unitPrice
               FROM price_rule
               WHERE table_id = CAST(:tid AS uuid)
               ORDER BY reader_group, paper_size, color, sides""",
            {"tid": t["id"]},
        )
    return tables
