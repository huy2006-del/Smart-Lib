"""API Máy in & Site Agent (TV4 sở hữu — bản chạy thật trên PostgreSQL khớp hợp đồng BE 1)."""

from __future__ import annotations

import re
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.bao_mat import (
    AuthUser,
    CallerContext,
    IpClient,
    can_vai_tro,
    dich_vu,
    dich_vu_hoac_vai_tro,
)
from app.core.chong_trung import IdemKey, chay_mot_lan
from app.core.db import db
from app.core.loi import AppError
from app.ho_tro_van_hanh.domain.audit_service import ghi_nhat_ky

router = APIRouter(tags=["04 Máy in & Agent (TV4)"])

PrinterStatus = Literal["READY", "OFFLINE", "ERROR", "MAINTENANCE"]

QR_PATTERN = re.compile(r"^SLP1\.[A-Za-z0-9][A-Za-z0-9._-]{1,90}$")


def kiem_tra_ma_qr(qr_code: str) -> str:
    """Kiểm tra định dạng mã QR máy in bắt buộc bắt đầu bằng SLP1."""
    if not QR_PATTERN.match(qr_code):
        raise AppError(422, "INVALID_PRINTER_QR", "Mã QR máy in phải bắt đầu bằng SLP1.")
    return qr_code


class TaoMayInReq(BaseModel):
    agentId: uuid.UUID
    qrCode: str = Field(min_length=3, max_length=100)
    name: str | None = Field(default=None, max_length=200)
    status: PrinterStatus = "READY"
    supportsColor: bool = False
    supportsA3: bool = False


class GuiLenhMayInReq(BaseModel):
    jobId: str
    jobCode: str
    downloadUrl: str
    sheets: int = Field(ge=1)
    options: dict[str, Any] = Field(default_factory=dict)


class CapNhatTrangThaiMayInReq(BaseModel):
    status: PrinterStatus | None = None
    name: str | None = Field(default=None, max_length=200)
    supportsColor: bool | None = None
    supportsA3: bool | None = None


class CapNhatStatusMayInReq(BaseModel):
    status: PrinterStatus
    reason: str | None = Field(default=None, max_length=500)


class CapNhatQrMayInReq(BaseModel):
    qrCode: str = Field(min_length=3, max_length=100)


class DongBoMayInItem(BaseModel):
    qrCode: str = Field(min_length=3, max_length=100)
    name: str | None = Field(default=None, max_length=200)
    status: PrinterStatus | None = None
    supportsColor: bool | None = None
    supportsA3: bool | None = None


class DongBoQrMayInReq(BaseModel):
    agentId: uuid.UUID
    printers: list[DongBoMayInItem] = Field(default_factory=list)


class DangKyAgentReq(BaseModel):
    agentId: uuid.UUID | None = None
    campusId: uuid.UUID
    version: str = Field(min_length=1, max_length=50)
    printers: list[DongBoMayInItem] = Field(default_factory=list)


class TrangThaiMayInHeartbeat(BaseModel):
    printerId: uuid.UUID | None = None
    qrCode: str | None = None
    status: PrinterStatus


class HeartbeatAgentReq(BaseModel):
    online: bool = True
    version: str | None = Field(default=None, min_length=1, max_length=50)
    printers: list[TrangThaiMayInHeartbeat] = Field(default_factory=list)


def _dong_bo_danh_sach_may_in(agent_id: uuid.UUID, items: list[DongBoMayInItem]) -> list[dict[str, Any]]:
    """Upsert danh sách máy in theo qr_code (đã kiểm tra SLP1.*) trong transaction hiện tại."""
    synced: list[dict[str, Any]] = []
    for item in items:
        row = db.one(
            """INSERT INTO printer (id, agent_id, qr_code, name, status, supports_color, supports_a3)
               VALUES (
                   CAST(:id AS uuid),
                   CAST(:agent_id AS uuid),
                   :qr,
                   :name,
                   :st,
                   :color,
                   :a3
               )
               ON CONFLICT (qr_code) DO UPDATE SET
                   agent_id = EXCLUDED.agent_id,
                   name = COALESCE(:name, printer.name),
                   status = COALESCE(:st_update, printer.status),
                   supports_color = COALESCE(:color_update, printer.supports_color),
                   supports_a3 = COALESCE(:a3_update, printer.supports_a3)
               RETURNING id::text AS "printerId", agent_id::text AS "agentId", qr_code AS "qrCode",
                         COALESCE(name, qr_code) AS name, status,
                         supports_color AS "supportsColor", supports_a3 AS "supportsA3" """,
            {
                "id": str(uuid.uuid4()),
                "agent_id": str(agent_id),
                "qr": item.qrCode,
                "name": item.name,
                "st": item.status or "READY",
                "st_update": item.status,
                "color": item.supportsColor if item.supportsColor is not None else False,
                "color_update": item.supportsColor,
                "a3": item.supportsA3 if item.supportsA3 is not None else False,
                "a3_update": item.supportsA3,
            },
        )
        assert row is not None
        synced.append(row)
    return synced


@router.get("/printers", summary="Danh sách máy in đang đăng ký trong BE 2")
def danh_sach_may_in(_: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2", "ADMIN")) -> list[dict[str, Any]]:
    return db.many(
        """SELECT p.id::text AS "printerId", a.campus_id::text AS "campusId", p.agent_id::text AS "agentId",
                  p.qr_code AS "qrCode", COALESCE(p.name, p.qr_code) AS name, p.status,
                  p.supports_color AS "supportsColor", p.supports_a3 AS "supportsA3",
                  a.online AS "agentOnline", a.last_seen AS "agentLastSeen"
           FROM printer p
           JOIN site_agent a ON a.id = p.agent_id
           ORDER BY p.qr_code"""
    )


@router.post("/printers", status_code=201, summary="Tạo mới máy in (CRUD - TV4)")
def tao_may_in(
    body: TaoMayInReq,
    _: AuthUser = can_vai_tro("SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    qr = kiem_tra_ma_qr(body.qrCode)

    agent = db.one("SELECT id FROM site_agent WHERE id = CAST(:id AS uuid)", {"id": str(body.agentId)})
    if not agent:
        raise AppError(404, "AGENT_NOT_FOUND", "Không tìm thấy Site Agent")

    trung = db.one("SELECT id FROM printer WHERE qr_code = :qr", {"qr": qr})
    if trung:
        raise AppError(409, "PRINTER_QR_EXISTS", f"Mã QR {qr} đã tồn tại")

    row = db.one(
        """INSERT INTO printer (id, agent_id, qr_code, name, status, supports_color, supports_a3)
           VALUES (CAST(:id AS uuid), CAST(:agent_id AS uuid), :qr, :name, :st, :color, :a3)
           RETURNING id::text AS "printerId", agent_id::text AS "agentId", qr_code AS "qrCode",
                     COALESCE(name, qr_code) AS name, status,
                     supports_color AS "supportsColor", supports_a3 AS "supportsA3" """,
        {
            "id": str(uuid.uuid4()),
            "agent_id": str(body.agentId),
            "qr": qr,
            "name": body.name,
            "st": body.status,
            "color": body.supportsColor,
            "a3": body.supportsA3,
        },
    )
    assert row is not None
    return row


@router.post("/printers/sync-qr", summary="Đồng bộ hàng loạt mã QR máy in SLP1.* theo Site Agent (TV4)")
def dong_bo_qr_may_in(
    body: DongBoQrMayInReq,
    req: Request,
    ip: IpClient,
    caller: CallerContext = dich_vu_hoac_vai_tro("SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    for item in body.printers:
        kiem_tra_ma_qr(item.qrCode)

    agent = db.one("SELECT id FROM site_agent WHERE id = CAST(:id AS uuid)", {"id": str(body.agentId)})
    if not agent:
        raise AppError(404, "AGENT_NOT_FOUND", "Không tìm thấy Site Agent")

    with db.atomic():
        synced = _dong_bo_danh_sach_may_in(body.agentId, body.printers)
        ghi_nhat_ky(
            action="PRINTER_QR_BULK_SYNCED",
            staff_id=caller.user.id if caller.user else None,
            actor_id="internal_service" if caller.is_internal_service else None,
            target_type="SITE_AGENT",
            target_id=str(body.agentId),
            after={
                "agentId": str(body.agentId),
                "count": len(synced),
                "qrCodes": [p["qrCode"] for p in synced],
            },
            ip=ip,
            request_id=getattr(req.state, "request_id", None),
        )

    return {
        "agentId": str(body.agentId),
        "synced": synced,
        "count": len(synced),
    }


@router.get(
    "/printers/by-qr/{ma_qr}",
    dependencies=[Depends(dich_vu)],
    summary="UC-14 Tra cứu máy in theo mã QR dán trên máy (khớp BE 1 http.py)",
)
def tra_cuu_theo_qr(ma_qr: str) -> dict[str, Any]:
    row = db.one(
        """SELECT p.id::text AS id, a.campus_id::text AS campus_id,
                  COALESCE(p.name, p.qr_code) AS name, p.status,
                  p.supports_color, p.supports_a3, a.online AS agent_online
           FROM printer p
           JOIN site_agent a ON a.id = p.agent_id
           WHERE p.qr_code = :qr""",
        {"qr": ma_qr},
    )
    if not row:
        raise AppError(404, "PRINTER_NOT_FOUND", f"Không tìm thấy máy in với mã QR {ma_qr}")
    effective_status = "OFFLINE" if not row["agent_online"] else row["status"]
    return {
        "printerId": row["id"],
        "campusId": row["campus_id"],
        "name": row["name"],
        "status": effective_status,
        "supportsColor": row["supports_color"],
        "supportsA3": row["supports_a3"],
    }


@router.get("/printers/{printer_id}", summary="Xem chi tiết 1 máy in (CRUD - TV4)")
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
    "/printers/{printer_id}/jobs",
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


@router.patch("/printers/{printer_id}", summary="Cập nhật thông tin máy in (TV4 mở rộng CRUD & heartbeat Agent)")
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
           RETURNING id::text AS "printerId", agent_id::text AS "agentId", qr_code AS "qrCode",
                     COALESCE(name, qr_code) AS name, status,
                     supports_color AS "supportsColor", supports_a3 AS "supportsA3" """,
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


@router.patch("/printers/{printer_id}/status", summary="Cập nhật trạng thái máy in & ghi Audit Log (TV4)")
def cap_nhat_trang_thai_may_in(
    printer_id: uuid.UUID,
    body: CapNhatStatusMayInReq,
    req: Request,
    ip: IpClient,
    caller: CallerContext = dich_vu_hoac_vai_tro("SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    with db.atomic():
        truoc = db.one(
            "SELECT id, status FROM printer WHERE id = CAST(:id AS uuid)",
            {"id": str(printer_id)},
        )
        if not truoc:
            raise AppError(404, "PRINTER_NOT_FOUND", "Không tìm thấy máy in")

        row = db.one(
            """UPDATE printer
               SET status = :st
               WHERE id = CAST(:id AS uuid)
               RETURNING id::text AS "printerId", agent_id::text AS "agentId", qr_code AS "qrCode",
                         COALESCE(name, qr_code) AS name, status,
                         supports_color AS "supportsColor", supports_a3 AS "supportsA3" """,
            {"id": str(printer_id), "st": body.status},
        )
        assert row is not None

        ghi_nhat_ky(
            action="PRINTER_STATUS_UPDATED",
            staff_id=caller.user.id if caller.user else None,
            actor_id="internal_service" if caller.is_internal_service else None,
            target_type="PRINTER",
            target_id=str(printer_id),
            before={"status": truoc["status"]},
            after={"status": row["status"], "reason": body.reason},
            ip=ip,
            request_id=getattr(req.state, "request_id", None),
        )
    return row


@router.patch("/printers/{printer_id}/qr", summary="Cập nhật mã QR SLP1.* của máy in & ghi Audit Log (TV4)")
def cap_nhat_qr_may_in(
    printer_id: uuid.UUID,
    body: CapNhatQrMayInReq,
    req: Request,
    ip: IpClient,
    u: AuthUser = can_vai_tro("SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    qr = kiem_tra_ma_qr(body.qrCode)

    with db.atomic():
        truoc = db.one(
            "SELECT id, qr_code FROM printer WHERE id = CAST(:id AS uuid)",
            {"id": str(printer_id)},
        )
        if not truoc:
            raise AppError(404, "PRINTER_NOT_FOUND", "Không tìm thấy máy in")

        trung = db.one(
            "SELECT id FROM printer WHERE qr_code = :qr AND id <> CAST(:id AS uuid)",
            {"qr": qr, "id": str(printer_id)},
        )
        if trung:
            raise AppError(409, "PRINTER_QR_EXISTS", f"Mã QR {qr} đã tồn tại")

        row = db.one(
            """UPDATE printer
               SET qr_code = :qr
               WHERE id = CAST(:id AS uuid)
               RETURNING id::text AS "printerId", agent_id::text AS "agentId", qr_code AS "qrCode",
                         COALESCE(name, qr_code) AS name, status,
                         supports_color AS "supportsColor", supports_a3 AS "supportsA3" """,
            {"id": str(printer_id), "qr": qr},
        )
        assert row is not None

        ghi_nhat_ky(
            action="PRINTER_QR_SYNCED",
            staff_id=u.id,
            target_type="PRINTER",
            target_id=str(printer_id),
            before={"qrCode": truoc["qr_code"]},
            after={"qrCode": row["qrCode"]},
            ip=ip,
            request_id=getattr(req.state, "request_id", None),
        )
    return row


@router.delete("/printers/{printer_id}", status_code=204, summary="Xóa máy in (CRUD - TV4)")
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


@router.get("/agents", summary="Danh sách Site Agent đang đăng ký trong BE 2 (TV4)")
def danh_sach_agent(_: AuthUser = can_vai_tro("LIBRARIAN", "SUPPORT_L2", "ADMIN")) -> list[dict[str, Any]]:
    return db.many(
        """SELECT a.id::text AS "agentId",
                  a.campus_id::text AS "campusId",
                  a.version,
                  a.online,
                  a.last_seen AS "lastSeen",
                  COUNT(p.id)::int AS "printerCount"
           FROM site_agent a
           LEFT JOIN printer p ON p.agent_id = a.id
           GROUP BY a.id, a.campus_id, a.version, a.online, a.last_seen
           ORDER BY a.last_seen DESC NULLS LAST, a.id"""
    )


@router.post("/agents/register", status_code=201, summary="Đăng ký / cập nhật Site Agent & đồng bộ máy in (TV4)")
def dang_ky_agent(
    body: DangKyAgentReq,
    req: Request,
    ip: IpClient,
    caller: CallerContext = dich_vu_hoac_vai_tro("SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    for item in body.printers:
        kiem_tra_ma_qr(item.qrCode)

    agent_id = body.agentId or uuid.uuid4()

    with db.atomic():
        agent_row = db.one(
            """INSERT INTO site_agent (id, campus_id, version, online, last_seen)
               VALUES (CAST(:id AS uuid), CAST(:campus_id AS uuid), :version, TRUE, NOW())
               ON CONFLICT (id) DO UPDATE SET
                   campus_id = EXCLUDED.campus_id,
                   version = EXCLUDED.version,
                   online = TRUE,
                   last_seen = NOW()
               RETURNING id::text AS "agentId", campus_id::text AS "campusId",
                         version, online, last_seen AS "lastSeen" """,
            {
                "id": str(agent_id),
                "campus_id": str(body.campusId),
                "version": body.version,
            },
        )
        assert agent_row is not None

        printers = _dong_bo_danh_sach_may_in(agent_id, body.printers) if body.printers else []

        ghi_nhat_ky(
            action="SITE_AGENT_REGISTERED",
            staff_id=caller.user.id if caller.user else None,
            actor_id="internal_service" if caller.is_internal_service else None,
            target_type="SITE_AGENT",
            target_id=str(agent_id),
            after={
                "agentId": str(agent_id),
                "campusId": str(body.campusId),
                "version": body.version,
                "printerCount": len(printers),
            },
            ip=ip,
            request_id=getattr(req.state, "request_id", None),
        )

    return {**agent_row, "printers": printers}


@router.post("/agents/{agent_id}/heartbeat", summary="Site Agent gửi nhịp tim & cập nhật trạng thái máy in (TV4)")
def heartbeat_agent(
    agent_id: uuid.UUID,
    body: HeartbeatAgentReq,
    _: CallerContext = dich_vu_hoac_vai_tro("SUPPORT_L2", "ADMIN"),
) -> dict[str, Any]:
    with db.atomic():
        agent_row = db.one(
            """UPDATE site_agent
               SET last_seen = NOW(),
                   online = :online,
                   version = COALESCE(:version, version)
               WHERE id = CAST(:id AS uuid)
               RETURNING id::text AS "agentId", campus_id::text AS "campusId",
                         version, online, last_seen AS "lastSeen" """,
            {
                "id": str(agent_id),
                "online": body.online,
                "version": body.version,
            },
        )
        if not agent_row:
            raise AppError(404, "AGENT_NOT_FOUND", "Không tìm thấy Site Agent")

        updated_printers: list[dict[str, Any]] = []
        for item in body.printers:
            if item.printerId is not None:
                updated = db.one(
                    """UPDATE printer
                       SET status = :st
                       WHERE id = CAST(:pid AS uuid) AND agent_id = CAST(:aid AS uuid)
                       RETURNING id::text AS "printerId", qr_code AS "qrCode", status""",
                    {"st": item.status, "pid": str(item.printerId), "aid": str(agent_id)},
                )
            elif item.qrCode is not None:
                updated = db.one(
                    """UPDATE printer
                       SET status = :st
                       WHERE qr_code = :qr AND agent_id = CAST(:aid AS uuid)
                       RETURNING id::text AS "printerId", qr_code AS "qrCode", status""",
                    {"st": item.status, "qr": item.qrCode, "aid": str(agent_id)},
                )
            else:
                updated = None

            if updated is not None:
                updated_printers.append(updated)

    return {**agent_row, "updatedPrinters": updated_printers}
