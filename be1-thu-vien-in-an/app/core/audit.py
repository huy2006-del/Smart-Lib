"""Ghi sự kiện cùng transaction nghiệp vụ. Chỉ worker gửi HTTP sau commit."""

import json
import logging
from collections.abc import Callable
from datetime import date
from decimal import Decimal
from functools import wraps
from typing import Any
from uuid import UUID

from fastapi.encoders import jsonable_encoder

from app.chung.be2.http import Be2Http
from app.chung.phu_thuoc import ctx
from app.core.config import settings
from app.core.db import db

log = logging.getLogger(__name__)


def cung_giao_dich[**P, R](fn: Callable[P, R]) -> Callable[P, R]:
    """Cho các handler đồng bộ ghi cả thay đổi dữ liệu và sự kiện trong một lần commit."""

    @wraps(fn)
    def run(*args: P.args, **kwargs: P.kwargs) -> R:
        with db.atomic():
            return fn(*args, **kwargs)

    return run


# Chỉ lấy trường nghiệp vụ đã biết. Không lưu nội dung yêu cầu, thông tin đăng nhập hay bí mật TOTP.
_FIELDS = {
    "role",
    "campus_ids",
    "allowed_networks",
    "mfa_required",
    "cidrs",
    "card_type",
    "active",
    "consent_version",
    "is_pilot",
    "id",
    "isbn",
    "name",
    "authors",
    "publisher",
    "pub_year",
    "subject",
    "material_type",
    "created_at",
    "title_id",
    "barcode",
    "campus_id",
    "shelf_code",
    "status",
    "titles",
    "copies",
    "user_group",
    "max_items",
    "loan_days",
    "max_renewals",
    "renew_days",
    "fine_per_day",
    "effective_from",
    "effective_to",
    "scope",
    "source",
    "activated_by",
    "reason",
    "per_user_sheet_limit",
    "started_at",
    "auto_end_at",
    "ended_at",
    "ended_by",
    "loan_id",
    "user_id",
    "fine_type",
    "amount",
    "note",
    "updated_at",
    "ils_sync",
}


def ghi_audit(
    *,
    actorId: str | None,
    action: str,
    targetType: str,
    targetId: str,
    before: Any = None,
    after: Any = None,
    ip: str | None = None,
) -> None:
    def clean(data: Any) -> dict[str, Any] | None:
        if not isinstance(data, dict):
            return None
        return {
            k: v
            for k, v in data.items()
            if k in _FIELDS
            and (
                v is None
                or isinstance(v, (str, bool, int, float, Decimal, date, UUID))
                or (isinstance(v, list) and all(isinstance(item, str) for item in v))
            )
        }

    event = {
        "actorId": actorId,
        "action": action,
        "targetType": targetType,
        "targetId": targetId,
        "before": clean(before),
        "after": clean(after),
        "ip": ip or None,
    }
    db.exec(
        "INSERT INTO audit_outbox(payload) VALUES(CAST(:event AS jsonb))",
        {"event": json.dumps(jsonable_encoder(event))},
    )


def _gui(id: str, payload: dict[str, Any]) -> None:
    client = ctx.be2
    if isinstance(client, Be2Http):
        # ghi_audit của client HTTP nuốt lỗi. _call báo lỗi và hỗ trợ Idempotency-Key.
        client._call("POST", "/audit-logs", payload, id)
    else:
        client.ghi_audit(**payload)


def gui_bu() -> None:
    def chay() -> None:
        rows = db.many(
            """SELECT id,payload,attempts FROM audit_outbox
            WHERE status='PENDING' AND next_attempt_at<=now()
            ORDER BY next_attempt_at, id LIMIT :size""",
            {"size": settings.AUDIT_BATCH_SIZE},
        )
        for row in rows:
            try:
                _gui(str(row["id"]), row["payload"])
            except Exception as exc:
                n = row["attempts"] + 1
                state = "FAILED" if n >= settings.AUDIT_MAX_ATTEMPTS else "PENDING"
                db.exec(
                    """UPDATE audit_outbox SET attempts=:n, status=:state,
                         next_attempt_at=now()+make_interval(secs=>:delay) WHERE id=:id""",
                    {"id": row["id"], "n": n, "state": state, "delay": min(3600, 30 * 2 ** min(n - 1, 7))},
                )
                log.warning("Audit %s lần %s %s (%s)", row["id"], n, state, type(exc).__name__)
            else:
                db.exec("DELETE FROM audit_outbox WHERE id=:id", {"id": row["id"]})

    db.with_job_lock("audit-outbox", chay)
