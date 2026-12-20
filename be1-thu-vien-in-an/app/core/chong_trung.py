"""Chống gửi trùng bằng header Idempotency-Key (BRD 6, 15; SQ-02, SQ-03).

Gửi lại cùng key trả đúng kết quả lần đầu, không tạo bản ghi thứ hai. Lần đầu lỗi thì xóa key để client thử lại.

Dùng trong router:
    def muon(..., key: IdemKey, req: Request):
        return chay_mot_lan(req, u.id, key, lambda: svc.muon(...), status=201)
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from typing import Annotated, Any

from fastapi import Depends, Header, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, xung_dot

_Header = Annotated[
    str | None,
    Header(alias="Idempotency-Key", description="UUID do client sinh, gửi lại đúng key này khi thử lại"),
]


async def _doc_key(req: Request, key: _Header = None) -> str | None:
    # Đọc trong dependency async, kể cả endpoint không khai báo body.
    req.state.idem_body = await req.body()
    return key


IdemKey = Annotated[str | None, Depends(_doc_key)]


def _bam(req: Request) -> str:
    raw = getattr(req.state, "idem_body", getattr(req, "_body", b""))
    try:
        body = json.dumps(json.loads(raw), separators=(",", ":"), sort_keys=True).encode()
    except (ValueError, UnicodeDecodeError):
        body = raw
    route = json.dumps([req.method, req.url.path, sorted(req.query_params.multi_items())]).encode()
    return hashlib.sha256(route + b"\n" + body).hexdigest()


def chay_mot_lan(req: Request, owner: str, key: str | None, fn: Callable[[], Any], status: int = 200) -> JSONResponse:
    """Cùng transaction với mọi db.exec/one/tx bên trong fn. Không bao phủ tác dụng phụ qua HTTP."""
    if not key or len(key) > 100:
        raise AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Thiếu header Idempotency-Key (tối đa 100 ký tự)")
    route = f"{req.method} {getattr(req.scope.get('route'), 'path', req.url.path)}"
    p = {"o": owner, "k": key, "r": route, "hash": _bam(req), "minutes": settings.IDEMPOTENCY_STALE_MINUTES}
    with db.atomic():
        lock = db.one("SELECT pg_try_advisory_xact_lock(hashtext(:o),hashtext(:k)) AS ok", p)
        if not lock or not lock["ok"]:
            raise xung_dot("REQUEST_IN_PROGRESS", "Yêu cầu trước đang được xử lý")
        rec = db.one(
            """SELECT *, created_at < now()-make_interval(mins=>:minutes) AS stale
            FROM idempotency_record WHERE user_id=:o AND idem_key=:k FOR UPDATE""",
            p,
        )
        if rec:
            # Bản ghi trước migration chỉ có mẫu route. Không chạy lại tác vụ đã hoàn tất.
            if rec["route"] != route or rec["request_hash"] not in (None, p["hash"]):
                raise AppError(422, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key đã dùng cho thao tác khác")
            if rec["status"] == "DONE":
                return JSONResponse(
                    rec["response_body"], status_code=rec["response_status"], headers={"Idempotent-Replayed": "true"}
                )
            if not rec["stale"]:
                raise xung_dot("REQUEST_IN_PROGRESS", "Yêu cầu trước đang được xử lý")
            db.exec("DELETE FROM idempotency_record WHERE user_id=:o AND idem_key=:k", p)
        db.exec(
            """INSERT INTO idempotency_record(user_id,idem_key,route,request_hash)
            VALUES(:o,:k,:r,:hash)""",
            p,
        )
        body = jsonable_encoder(fn())
        db.exec(
            """UPDATE idempotency_record SET status='DONE',response_status=:s,response_body=CAST(:b AS jsonb)
            WHERE user_id=:o AND idem_key=:k""",
            {**p, "s": status, "b": json.dumps(body)},
        )
        return JSONResponse(body, status_code=status)
