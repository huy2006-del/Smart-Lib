"""Chống gửi trùng theo header Idempotency-Key (đồng bộ chuẩn BE 1 cho thanh toán, hoàn tiền, nhả lệnh in)."""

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
    Header(alias="Idempotency-Key", description="Khóa chống trùng (tối đa 128 ký tự)"),
]


async def _doc_key(req: Request, key: _Header = None) -> str | None:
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


def chay_mot_lan(req: Request, scope: str, key: str | None, fn: Callable[[], Any], status: int = 200) -> JSONResponse:
    """Chạy `fn` trong 1 transaction nguyên tử cùng bảng `idempotency_record`. Gửi lặp trả kết quả cũ + Idempotent-Replayed."""
    if not key or len(key) > 128:
        raise AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Thiếu header Idempotency-Key (tối đa 128 ký tự)")
    p = {"s": scope, "k": key, "hash": _bam(req), "minutes": settings.IDEMPOTENCY_STALE_MINUTES}
    with db.atomic():
        lock = db.one("SELECT pg_try_advisory_xact_lock(hashtext(:s), hashtext(:k)) AS ok", p)
        if not lock or not lock["ok"]:
            raise xung_dot("REQUEST_IN_PROGRESS", "Yêu cầu trước đang được xử lý")
        rec = db.one(
            """SELECT scope, idem_key, request_hash, status_code, response_body,
                      created_at < now() - make_interval(mins => :minutes) AS stale
               FROM idempotency_record
               WHERE scope = :s AND idem_key = :k
               FOR UPDATE""",
            p,
        )
        if rec:
            if rec["request_hash"] != p["hash"]:
                raise AppError(422, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key đã dùng cho dữ liệu khác")
            if rec["status_code"] > 0:
                return JSONResponse(
                    rec["response_body"],
                    status_code=rec["status_code"],
                    headers={"Idempotent-Replayed": "true"},
                )
            if not rec["stale"]:
                raise xung_dot("REQUEST_IN_PROGRESS", "Yêu cầu trước đang được xử lý")
            db.exec("DELETE FROM idempotency_record WHERE scope = :s AND idem_key = :k", p)

        db.exec(
            """INSERT INTO idempotency_record(scope, idem_key, request_hash, status_code, response_body)
               VALUES (:s, :k, :hash, 0, '{}'::jsonb)""",
            p,
        )
        body = jsonable_encoder(fn())
        db.exec(
            """UPDATE idempotency_record
               SET status_code = :sc, response_body = CAST(:b AS jsonb)
               WHERE scope = :s AND idem_key = :k""",
            {**p, "sc": status, "b": json.dumps(body)},
        )
        return JSONResponse(body, status_code=status)
