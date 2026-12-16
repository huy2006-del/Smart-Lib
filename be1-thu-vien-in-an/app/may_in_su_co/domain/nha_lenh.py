"""UC-14, SQ-04: nhả lệnh bằng QR cố định dán trên máy in.

Máy photocopy thường không có camera hay đầu đọc thẻ, nên đảo chiều: sinh viên dùng app quét mã dán trên máy,
BE 1 nhả các lệnh đã trả tiền của người đó tại cơ sở của máy, rồi nhờ BE 2 đẩy lệnh xuống agent của máy.

Chống nhả từ xa (chụp QR mang về): chỉ nhận yêu cầu từ mạng thư viện của cơ sở (campus.self_service_networks).
Rủi ro còn lại được chấp nhận: người đứng cạnh máy có thể lấy bản in nếu chủ lệnh rời đi.
"""

from __future__ import annotations

import logging
from typing import Any

from app.chung.be2.client import Be2Error
from app.chung.phu_thuoc import ctx
from app.core.bao_mat import AuthUser
from app.core.db import db
from app.core.loi import AppError
from app.core.mang import kiem_tra_mang_thu_vien

log = logging.getLogger("nha_lenh")

QR_MAY_IN_PREFIX = "SLP1."


def nha_tai_may(u: AuthUser, printer_qr: str, job_ids: list[str] | None, ip: str) -> dict[str, Any]:
    if not printer_qr.startswith(QR_MAY_IN_PREFIX):
        raise AppError(422, "PRINTER_QR_INVALID", "Mã QR không phải mã máy in của thư viện")
    try:
        may = ctx.be2.tra_cuu_may_in(printer_qr)
    except Exception as e:  # noqa: BLE001
        raise AppError(
            503, "PRINTER_GATEWAY_UNAVAILABLE", "Chưa kết nối được máy in, vui lòng thử lại hoặc báo thủ thư"
        ) from e
    if not may:
        raise AppError(404, "PRINTER_NOT_FOUND", "Không tìm thấy máy in này")
    kiem_tra_mang_thu_vien(db, may["campusId"], ip)
    if may["status"] not in ("READY", "BUSY"):
        raise AppError(409, "PRINTER_UNAVAILABLE", "Máy in đang không sẵn sàng, hãy chọn máy khác")

    user = db.one("SELECT status FROM app_user WHERE id = :id", {"id": u.id})
    if not user or user["status"] != "ACTIVE":
        raise AppError(403, "ACCOUNT_INACTIVE", "Tài khoản không được phép in")

    jobs = db.many(
        """SELECT j.*, f.pdf_storage_key FROM print_job j JOIN print_file f ON f.id = j.file_id
           WHERE j.user_id = :u AND j.campus_id = :c AND j.status = 'HELD' AND j.expires_at > now()
             AND (CAST(:ids AS uuid[]) IS NULL OR j.id = ANY(CAST(:ids AS uuid[]))) ORDER BY j.created_at""",
        {"u": u.id, "c": may["campusId"], "ids": job_ids or None},
    )
    if not jobs:
        raise AppError(404, "NO_JOB_TO_RELEASE", "Bạn không có lệnh in đã thanh toán tại cơ sở của máy này")

    released: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    for j in jobs:
        if j["color"] == "COLOR" and not may["supportsColor"]:
            skipped.append({"id": j["id"], "code": j["code"], "reason": "PRINTER_NO_COLOR"})
            continue
        if j["paper_size"] == "A3" and not may["supportsA3"]:
            skipped.append({"id": j["id"], "code": j["code"], "reason": "PRINTER_NO_A3"})
            continue
        # HELD → RELEASED nguyên tử: chặn nhả hai lần
        r = db.one(
            """UPDATE print_job SET status = 'RELEASED', printer_id = :p, printer_name = :n, released_at = now()
                      WHERE id = :id AND status = 'HELD' RETURNING *""",
            {"id": j["id"], "p": may["printerId"], "n": may["name"]},
        )
        if not r:
            skipped.append({"id": j["id"], "code": j["code"], "reason": "JOB_NOT_RELEASABLE"})
            continue
        try:
            ctx.be2.gui_lenh_toi_may(
                printerId=may["printerId"],
                jobId=str(j["id"]),
                jobCode=j["code"],
                sheets=j["sheets_planned"],
                downloadUrl=ctx.kho.url_tai_ve(j["pdf_storage_key"], 300),
                options={
                    "copies": j["copies"],
                    "paper_size": j["paper_size"],
                    "color": j["color"],
                    "duplex": j["duplex"],
                    "page_range": j["page_range"],
                },
                idempotencyKey=f"{j['id']}:dispatch:{may['printerId']}",
            )
            released.append({"id": j["id"], "code": j["code"], "sheets": j["sheets_planned"]})
        except Exception as e:  # noqa: BLE001
            # Agent không nhận: trả lệnh về HELD để quét lại hoặc chọn máy khác
            db.exec(
                """UPDATE print_job SET status = 'HELD', printer_id = NULL, printer_name = NULL, released_at = NULL
                       WHERE id = :id AND status = 'RELEASED'""",
                {"id": j["id"]},
            )
            log.warning("Đẩy lệnh %s tới %s lỗi: %s", j["code"], may["printerId"], e)
            skipped.append(
                {"id": j["id"], "code": j["code"], "reason": e.code if isinstance(e, Be2Error) else "DISPATCH_FAILED"}
            )
    if not released:
        raise AppError(409, "NOTHING_RELEASED", "Không nhả được lệnh nào tới máy này", {"skipped": skipped})
    return {"printer": {"id": may["printerId"], "name": may["name"]}, "released": released, "skipped": skipped}
