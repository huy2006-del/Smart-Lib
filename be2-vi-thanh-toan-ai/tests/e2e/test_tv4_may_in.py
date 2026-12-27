"""API Máy in & Site Agent (TV4 sở hữu — bản chạy thật trên PostgreSQL khớp hợp đồng BE 1)."""

from __future__ import annotations

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.bao_mat import AuthUser, can_vai_tro, dich_vu
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.db import db
from app.core.loi import AppError

router = APIRouter(prefix="/printers", tags=["04 Máy in & Agent (TV4)"])


class TaoMayInReq(BaseModel):
    agentId: uuid.UUID
    qrCode: str = Field(min_length=3, max_length=100)
    name: str | None = Field(default=None, max_length=200)
    status: Literal["READY", "OFFLINE", "MAINTENANCE", "ERROR"] = "READY"
    supportsColor: bool = False
    supportsA3: bool = False


class GuiLenhMayInReq(BaseModel):
    jobId: str
    jobCode: str
    downloadUrl: str
    sheets: int = Field(ge=1)
    options: dict[str, Any] = Field(default_factory=dict)


class CapNhatTrangThaiMayInReq(BaseModel):
    status: Literal["READY", "OFFLINE", "MAINTENANCE", "ERROR"] | None = None
    name: str | None = Field(default=None, max_length=200)
    supportsColor: bool | None = None
    supportsA3: bool | None = None


@router.get("", summary="Danh sách máy in đang đăng ký trong BE 2")
def danh_sach_may_in(_: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2", "ADMIN")) -> list[dict[str, Any]]:
    return db.many(
        """SELECT p.id::text AS "printerId", a.campus_id::text AS "campusId", p.qr_code AS "qrCode",
                  COALESCE(p.name, p.qr_code) AS name, p.status,
                  p.supports_color AS "supportsColor", p.supports_a3 AS "supportsA3",
                  a.online AS "agentOnline", a.last_seen AS "agentLastSeen"
           FROM printer p
           JOIN site_agent a ON a.id = p.agent_id
           ORDER BY p.qr_code"""
    )


@router.post("", status_code=201, summary="Tạo mới máy in (CRUD - TV4)")
def tao_may_in(
    body: TaoMayInReq,
    _: AuthUser = can_vai_tro("SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    agent = db.one("SELECT id FROM site_agent WHERE id = CAST(:id AS uuid)", {"id": str(body.agentId)})
    if not agent:
        raise AppError(404, "AGENT_NOT_FOUND", "Không tìm thấy Site Agent")

    trung = db.one("SELECT id FROM printer WHERE qr_code = :qr", {"qr": body.qrCode})
    if trung:
        raise AppError(409, "PRINTER_QR_EXISTS", f"Mã QR {body.qrCode} đã tồn tại")

    row = db.one(
        """INSERT INTO printer (id, agent_id, qr_code, name, status, supports_color, supports_a3)
           VALUES (CAST(:id AS uuid), CAST(:agent_id AS uuid), :qr, :name, :st, :color, :a3)
           RETURNING id::text AS "printerId", agent_id::text AS "agentId", qr_code AS "qrCode",
                     COALESCE(name, qr_code) AS name, status,
                     supports_color AS "supportsColor", supports_a3 AS "supportsA3"
        """,
        {
            "id": str(uuid.uuid4()),
            "agent_id": str(body.agentId),
            "qr": body.qrCode,
            "name": body.name,
            "st": body.status,
            "color": body.supportsColor,
            "a3": body.supportsA3,
        },
    )
    assert row is not None
    return row


@router.get(
    "/by-qr/{ma_qr}",
    dependencies=[Depends(dich_vu)],
    summary="UC-14 Tra cứu máy in theo mã QR dán trên máy (khớp BE 1 http.py)",
)
def tra_cuu_theo_qr(ma_qr: str) -> dict[str, Any]:
    row = db.one(
        """SELECT p.id::text AS id, a.campus_id::text AS campus_id,
                  COALESCE(p.name, p.qr_code) AS name, p.status,
                  p.supports_color, p.supports_a3
           FROM printer p
           JOIN site_agent a ON a.id = p.agent_id
           WHERE p.qr_code = :qr""",
        {"qr": ma_qr},
    )
    if not row:
        raise AppError(404, "PRINTER_NOT_FOUND", f"Không tìm thấy máy in với mã QR {ma_qr}")
    return {
        "printerId": row["id"],
        "campusId": row["campus_id"],
        "name": row["name"],
        "status": row["status"],
        "supportsColor": row["supports_color"],
        "supportsA3": row["supports_a3"],
    }


@router.get("/{printer_id}", summary="Xem chi tiết 1 máy in (CRUD - TV4)")
def chi_tiet_may_in(
    printer_id: uuid.UUID,
    _: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    row = db.one(
        """SELECT p.id::text AS "printerId", a.campus_id::text AS "campusId", p.agent_id::text AS "agentId",
                  p.qr_code AS "qrCode", COALESCE(p.name, p.qr_code) AS name, p.status,
                  p.supports_color AS "supportsColor", p.supports_a3 AS "supportsA3",
                  a.online AS "agentOnline", a.last_seen AS "agentLastSeen"
           FROM printer p
           JOIN site_agent a ON a.id = p.agent_id
           WHERE p.id = CAST(:id AS uuid)""",
        {"id": str(printer_id)},
    )
    if not row:
        raise AppError(404, "PRINTER_NOT_FOUND", "Không tìm thấy máy in")
    return row


@router.post(
    "/{printer_id}/jobs",
    status_code=201,
    dependencies=[Depends(dich_vu)],
    summary="SQ-04 Đẩy lệnh in xuống máy in / Site Agent (khớp BE 1 http.py, chống trùng Idempotency-Key)",
)
def gui_lenh_toi_may(
    printer_id: uuid.UUID,
    body: GuiLenhMayInReq,
    req: Request,
    idem_key: IdemKey,
) -> JSONResponse:
    def _thuc_hien() -> dict[str, str]:
        p = db.one(
            """SELECT p.id, p.status, a.online
               FROM printer p JOIN site_agent a ON a.id = p.agent_id
               WHERE p.id = CAST(:id AS uuid)""",
            {"id": str(printer_id)},
        )
        if not p:
            raise AppError(404, "PRINTER_NOT_FOUND", "Không tìm thấy máy in")
        if not p["online"]:
            raise AppError(503, "AGENT_OFFLINE", "Site Agent của máy in đang mất kết nối")
        if p["status"] != "READY":
            raise AppError(409, "PRINTER_NOT_READY", f"Máy in hiện ở trạng thái {p['status']}")
        return {"dispatchRef": f"dsp_{uuid.uuid4()}"}

    return chay_mot_lan(req, f"printer-dispatch:{printer_id}", idem_key, _thuc_hien, status=201)


@router.patch("/{printer_id}", summary="Cập nhật trạng thái máy in (TV4 mở rộng CRUD & heartbeat Agent)")
def cap_nhat_may_in(
    printer_id: uuid.UUID,
    body: CapNhatTrangThaiMayInReq,
    _: AuthUser = can_vai_tro("SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    row = db.one(
        """UPDATE printer
           SET status = COALESCE(:st, status),
               name = COALESCE(:name, name),
               supports_color = COALESCE(:color, supports_color),
               supports_a3 = COALESCE(:a3, supports_a3)
           WHERE id = CAST(:id AS uuid)
           RETURNING id::text AS "printerId", qr_code AS "qrCode", name, status,
                     supports_color AS "supportsColor", supports_a3 AS "supportsA3"
        """,
        {
            "id": str(printer_id),
            "st": body.status,
            "name": body.name,
            "color": body.supportsColor,
            "a3": body.supportsA3,
        },
    )
    if not row:
        raise AppError(404, "PRINTER_NOT_FOUND", "Không tìm thấy máy in")
    return row


@router.delete("/{printer_id}", status_code=204, summary="Xóa máy in (CRUD - TV4)")
def xoa_may_in(
    printer_id: uuid.UUID,
    _: AuthUser = can_vai_tro("SUPPORT_L2", "ADMIN"),
) -> Response:
    row = db.one(
        "DELETE FROM printer WHERE id = CAST(:id AS uuid) RETURNING id",
        {"id": str(printer_id)},
    )
    if not row:
        raise AppError(404, "PRINTER_NOT_FOUND", "Không tìm thấy máy in")
    return Response(status_code=204)
