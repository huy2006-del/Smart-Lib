"""Chống gửi trùng bằng header Idempotency-Key (BRD 6, 15; SQ-02, SQ-03).

Gửi lại cùng key trả đúng kết quả lần đầu, không tạo bản ghi thứ hai. Lần đầu lỗi thì xóa key để client thử lại.

Dùng trong router:
    def muon(..., key: IdemKey, req: Request):
        return chay_mot_lan(req, u.id, key, lambda: svc.muon(...), status=201)
"""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Annotated, Any

from fastapi import Header, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from app.core.db import db
from app.core.loi import AppError, xung_dot

IdemKey = Annotated[
    str | None,
    Header(alias="Idempotency-Key", description="UUID do client sinh, gửi lại đúng key này khi thử lại"),
]


def chay_mot_lan(req: Request, owner: str, key: str | None, fn: Callable[[], Any], status: int = 200) -> JSONResponse:
    if not key or len(key) > 100:
        raise AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Thiếu header Idempotency-Key (tối đa 100 ký tự)")
    route_obj = req.scope.get("route")
    route = f"{req.method} {getattr(route_obj, 'path', req.url.path)}"

    inserted = db.exec(
        "INSERT INTO idempotency_record (user_id, idem_key, route) VALUES (:o, :k, :r) ON CONFLICT DO NOTHING",
        {"o": owner, "k": key, "r": route},
    )
    if not inserted:
        rec = db.one("SELECT * FROM idempotency_record WHERE user_id = :o AND idem_key = :k", {"o": owner, "k": key})
        if not rec:
            raise xung_dot("IDEMPOTENCY_RETRY", "Vui lòng thử lại")
        if rec["route"] != route:
            raise AppError(422, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key đã dùng cho thao tác khác")
        if rec["status"] == "IN_PROGRESS":
            raise xung_dot("REQUEST_IN_PROGRESS", "Yêu cầu trước đang được xử lý")
        return JSONResponse(
            rec["response_body"], status_code=rec["response_status"], headers={"Idempotent-Replayed": "true"}
        )

    try:
        body = jsonable_encoder(fn())
    except BaseException:
        db.exec("DELETE FROM idempotency_record WHERE user_id = :o AND idem_key = :k", {"o": owner, "k": key})
        raise
    db.exec(
        "UPDATE idempotency_record SET status = 'DONE', response_status = :s, response_body = CAST(:b AS jsonb) "
        "WHERE user_id = :o AND idem_key = :k",
        {"o": owner, "k": key, "s": status, "b": json.dumps(body)},
    )
    return JSONResponse(body, status_code=status)
