"""Quyền dữ liệu cá nhân (UC-22, UC-49) và tác vụ nền ẩn danh/dọn dữ liệu quá hạn (JOB-06, SRS §5.3).

Quy tắc bắt buộc:
- audit_log: xóa khi quá 24 tháng (khớp trigger append-only).
- chat_session, answer, support_ticket, price_snapshot, payment.user_id: ẩn danh sau 12 tháng.
- idempotency_record: dọn sau 7 ngày.
- ledger_entry: KHÔNG xóa hay ẩn danh (giữ tối thiểu 10 năm theo Luật Kế toán).
"""

from __future__ import annotations

import json
import logging
import uuid
from typing import Any

from app.core.config import settings
from app.core.db import db

log = logging.getLogger("be2.job06")


def _hop_le_uuid(v: str | None) -> str | None:
    if not v:
        return None
    try:
        return str(uuid.UUID(str(v)))
    except ValueError:
        return None


def chay_job06(request_id: str | None = None) -> dict[str, int]:
    """Chạy JOB-06 trong một transaction nguyên tử và ghi audit tổng kết."""
    audit_months = max(24, settings.RETENTION_AUDIT_MONTHS)
    ai_months = max(1, settings.RETENTION_AI_CHAT_MONTHS)
    ticket_months = max(1, settings.RETENTION_TICKET_MONTHS)
    pay_months = max(1, settings.RETENTION_PAYMENT_USER_MONTHS)
    anon_id = settings.ANONYMIZED_USER_ID

    with db.atomic():
        del_audit = db.exec(
            "DELETE FROM audit_log WHERE created_at < now() - make_interval(months => :m)",
            {"m": audit_months},
        )
        anon_answer = db.exec(
            """UPDATE answer
               SET question = '[ANONYMIZED]', response = '[ANONYMIZED]'
               WHERE created_at < now() - make_interval(months => :m)
                 AND (question <> '[ANONYMIZED]' OR response <> '[ANONYMIZED]')""",
            {"m": ai_months},
        )
        anon_session = db.exec(
            """UPDATE chat_session
               SET user_id = CAST(:anon AS uuid)
               WHERE started_at < now() - make_interval(months => :m)
                 AND user_id <> CAST(:anon AS uuid)""",
            {"m": ai_months, "anon": anon_id},
        )
        anon_ticket = db.exec(
            """UPDATE support_ticket
               SET user_id = CAST(:anon AS uuid)
               WHERE created_at < now() - make_interval(months => :m)
                 AND status IN ('RESOLVED', 'CLOSED')
                 AND user_id <> CAST(:anon AS uuid)""",
            {"m": ticket_months, "anon": anon_id},
        )
        anon_snapshot = db.exec(
            """UPDATE price_snapshot
               SET user_id = CAST(:anon AS uuid)
               WHERE expires_at < now() - make_interval(months => :m)
                 AND user_id <> CAST(:anon AS uuid)""",
            {"m": pay_months, "anon": anon_id},
        )
        unlink_payment = db.exec(
            """UPDATE payment
               SET user_id = NULL
               WHERE created_at < now() - make_interval(months => :m)
                 AND user_id IS NOT NULL""",
            {"m": pay_months},
        )
        del_idem = db.exec("DELETE FROM idempotency_record WHERE created_at < now() - interval '7 days'")

        summary = {
            "deletedAuditLogs": del_audit,
            "deletedIdempotencyRecords": del_idem,
            "anonymizedAnswers": anon_answer,
            "anonymizedChatSessions": anon_session,
            "anonymizedTickets": anon_ticket,
            "anonymizedPriceSnapshots": anon_snapshot,
            "unlinkedPayments": unlink_payment,
        }
        db.exec(
            """INSERT INTO audit_log
                   (staff_id, action, target_ref, target_type, target_id, after_data, request_id, source_service)
               VALUES (NULL, 'RETENTION_JOB_COMPLETED', 'job:JOB-06', 'job', 'JOB-06',
                       CAST(:after AS jsonb), :rid, 'SCHEDULER')""",
            {"after": json.dumps(summary), "rid": request_id},
        )

    log.info("JOB-06 hoàn tất: %s", summary)
    return summary


def chay_dinh_ky() -> None:
    db.with_job_lock("be2-job06-retention", lambda: chay_job06(request_id="scheduler-job06"))


def an_danh_ban_doc(
    user_id: str,
    *,
    actor_id: str | None = None,
    reason: str = "UC-49 approved deletion",
    request_id: str | None = None,
) -> dict[str, Any]:
    """UC-49: Ẩn danh dữ liệu của một bạn đọc ở BE 2, giữ nguyên sổ cái 10 năm."""
    anon_id = settings.ANONYMIZED_USER_ID
    staff_uuid = _hop_le_uuid(actor_id)
    actor_ref = None if staff_uuid else (str(actor_id) if actor_id else None)

    with db.atomic():
        anon_answer = db.exec(
            """UPDATE answer a
               SET question = '[ANONYMIZED]', response = '[ANONYMIZED]'
               FROM chat_session s
               WHERE a.session_id = s.id AND s.user_id = CAST(:u AS uuid)
                 AND (a.question <> '[ANONYMIZED]' OR a.response <> '[ANONYMIZED]')""",
            {"u": user_id},
        )
        anon_session = db.exec(
            "UPDATE chat_session SET user_id = CAST(:anon AS uuid) WHERE user_id = CAST(:u AS uuid)",
            {"u": user_id, "anon": anon_id},
        )
        anon_ticket = db.exec(
            "UPDATE support_ticket SET user_id = CAST(:anon AS uuid) WHERE user_id = CAST(:u AS uuid)",
            {"u": user_id, "anon": anon_id},
        )
        anon_snapshot = db.exec(
            "UPDATE price_snapshot SET user_id = CAST(:anon AS uuid) WHERE user_id = CAST(:u AS uuid)",
            {"u": user_id, "anon": anon_id},
        )
        unlink_payment = db.exec(
            "UPDATE payment SET user_id = NULL WHERE user_id = CAST(:u AS uuid)",
            {"u": user_id},
        )
        summary: dict[str, Any] = {
            "userId": user_id,
            "anonymizedAnswers": anon_answer,
            "anonymizedChatSessions": anon_session,
            "anonymizedTickets": anon_ticket,
            "anonymizedPriceSnapshots": anon_snapshot,
            "unlinkedPayments": unlink_payment,
            "ledgerPreserved": True,
        }
        db.exec(
            """INSERT INTO audit_log
                   (staff_id, actor_ref, action, target_ref, target_type, target_id,
                    after_data, request_id, source_service)
               VALUES (CAST(:sid AS uuid), :aref, 'USER_DATA_ANONYMIZED', :tref, 'app_user', :tid,
                       CAST(:after AS jsonb), :rid, 'BE1')""",
            {
                "sid": staff_uuid,
                "aref": actor_ref,
                "tref": f"app_user:{user_id}",
                "tid": user_id,
                "after": json.dumps({"reason": reason, **summary}),
                "rid": request_id,
            },
        )
    return summary


def xuat_du_lieu_ban_doc(user_id: str) -> dict[str, Any]:
    """UC-22: Xuất toàn bộ dữ liệu cá nhân của một bạn đọc đang lưu tại BE 2."""
    payments = db.many(
        """SELECT id::text AS id, job_id::text AS job_id, fine_id::text AS fine_id,
                  provider, amount, status, provider_ref, created_at
           FROM payment WHERE user_id = CAST(:u AS uuid) ORDER BY created_at DESC""",
        {"u": user_id},
    )
    refunds = db.many(
        """SELECT r.id::text AS id, r.payment_id::text AS payment_id,
                  r.amount, r.status, r.reason, r.created_at
           FROM refund r
           JOIN payment p ON p.id = r.payment_id
           WHERE p.user_id = CAST(:u AS uuid)
           ORDER BY r.created_at DESC""",
        {"u": user_id},
    )
    snapshots = db.many(
        """SELECT id::text AS id, rule_id::text AS rule_id, amount,
                  billable_sheets, expires_at, used_at
           FROM price_snapshot WHERE user_id = CAST(:u AS uuid) ORDER BY expires_at DESC""",
        {"u": user_id},
    )
    sessions = db.many(
        """SELECT s.id::text AS id, s.started_at, s.ended_at,
                  COALESCE(
                      json_agg(
                          json_build_object(
                              'id', a.id::text,
                              'question', a.question,
                              'response', a.response,
                              'createdAt', a.created_at,
                              'helpful', f.helpful
                          ) ORDER BY a.created_at ASC
                      ) FILTER (WHERE a.id IS NOT NULL),
                      '[]'::json
                  ) AS answers
           FROM chat_session s
           LEFT JOIN answer a ON a.session_id = s.id
           LEFT JOIN feedback f ON f.answer_id = a.id
           WHERE s.user_id = CAST(:u AS uuid)
           GROUP BY s.id
           ORDER BY s.started_at DESC""",
        {"u": user_id},
    )
    tickets = db.many(
        """SELECT id::text AS id, job_id::text AS job_id, payment_id::text AS payment_id,
                  level, status, created_at
           FROM support_ticket WHERE user_id = CAST(:u AS uuid) ORDER BY created_at DESC""",
        {"u": user_id},
    )
    return {
        "userId": user_id,
        "payments": payments,
        "refunds": refunds,
        "priceSnapshots": snapshots,
        "chatSessions": sessions,
        "supportTickets": tickets,
    }
