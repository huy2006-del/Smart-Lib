"""Nghiệp vụ Nhật ký kiểm toán chống trùng outbox & cảnh báo bất thường (UC-48)."""

from __future__ import annotations

import json
import math
import uuid
from datetime import datetime
from typing import Any

from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError


def _parse_uuid(val: str | None) -> str | None:
    if not val:
        return None
    try:
        return str(uuid.UUID(str(val)))
    except ValueError:
        return None


def _dinh_dang_row(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(r["id"]),
        "staffId": str(r["staff_id"]) if r.get("staff_id") else None,
        "actorRef": r.get("actor_ref"),
        "approvalId": str(r["approval_id"]) if r.get("approval_id") else None,
        "action": r["action"],
        "targetRef": r["target_ref"],
        "targetType": r.get("target_type"),
        "targetId": r.get("target_id"),
        "before": r.get("before_data"),
        "after": r.get("after_data"),
        "ip": r.get("ip_address"),
        "requestId": r.get("request_id"),
        "idempotencyKey": r.get("idempotency_key"),
        "sourceService": r.get("source_service", "BE2"),
        "createdAt": r["created_at"],
    }


def chuan_hoa_payload(
    *,
    action: str,
    staff_id: str | None = None,
    actor_id: str | None = None,
    approval_id: str | None = None,
    target_ref: str | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    before: Any = None,
    after: Any = None,
    ip: str | None = None,
    request_id: str | None = None,
    idempotency_key: str | None = None,
    source_service: str = "BE2",
) -> dict[str, Any]:
    raw_actor = staff_id or actor_id
    parsed_staff = _parse_uuid(raw_actor)
    actor_ref = None if parsed_staff else (str(raw_actor) if raw_actor else None)

    resolved_target_ref = target_ref
    if not resolved_target_ref:
        if target_type and target_id:
            resolved_target_ref = f"{target_type}:{target_id}"
        else:
            resolved_target_ref = target_id or target_type or "unknown"

    return {
        "staff_id": parsed_staff,
        "actor_ref": actor_ref,
        "approval_id": _parse_uuid(approval_id),
        "action": action.strip(),
        "target_ref": resolved_target_ref,
        "target_type": target_type,
        "target_id": str(target_id) if target_id is not None else None,
        "before_data": json.dumps(before, default=str) if before is not None else None,
        "after_data": json.dumps(after, default=str) if after is not None else None,
        "ip_address": ip,
        "request_id": request_id,
        "idempotency_key": idempotency_key,
        "source_service": source_service or "BE2",
    }


def ghi_nhat_ky_co_meta(
    *,
    action: str,
    staff_id: str | None = None,
    actor_id: str | None = None,
    approval_id: str | None = None,
    target_ref: str | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    before: Any = None,
    after: Any = None,
    ip: str | None = None,
    request_id: str | None = None,
    idempotency_key: str | None = None,
    source_service: str = "BE2",
) -> tuple[dict[str, Any], bool]:
    """Ghi 1 dòng audit_log append-only; trả (record, replayed) để chống trùng outbox BE 1."""
    params = chuan_hoa_payload(
        action=action,
        staff_id=staff_id,
        actor_id=actor_id,
        approval_id=approval_id,
        target_ref=target_ref,
        target_type=target_type,
        target_id=target_id,
        before=before,
        after=after,
        ip=ip,
        request_id=request_id,
        idempotency_key=idempotency_key,
        source_service=source_service,
    )
    row = db.one(
        """INSERT INTO audit_log (
               staff_id, actor_ref, approval_id, action, target_ref,
               target_type, target_id, before_data, after_data,
               ip_address, request_id, idempotency_key, source_service
           )
           VALUES (
               CAST(:staff_id AS uuid), :actor_ref, CAST(:approval_id AS uuid), :action, :target_ref,
               :target_type, :target_id, CAST(:before_data AS jsonb), CAST(:after_data AS jsonb),
               :ip_address, :request_id, :idempotency_key, :source_service
           )
           ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
           RETURNING *""",
        params,
    )
    if row is not None:
        return _dinh_dang_row(row), False

    existing = db.one("SELECT * FROM audit_log WHERE idempotency_key = :k", {"k": idempotency_key})
    assert existing is not None
    return _dinh_dang_row(existing), True


def ghi_nhat_ky(**kwargs: Any) -> dict[str, Any]:
    record, _ = ghi_nhat_ky_co_meta(**kwargs)
    return record


def lay_nhat_ky_theo_id(audit_id: str) -> dict[str, Any]:
    row = db.one("SELECT * FROM audit_log WHERE id = CAST(:id AS uuid)", {"id": audit_id})
    if not row:
        raise AppError(404, "AUDIT_LOG_NOT_FOUND", "Không tìm thấy bản ghi nhật ký kiểm toán")
    return _dinh_dang_row(row)


def danh_sach_nhat_ky(
    *,
    action: str | None = None,
    staff_id: str | None = None,
    approval_id: str | None = None,
    target_type: str | None = None,
    target_ref: str | None = None,
    source_service: str | None = None,
    tu_luc: datetime | None = None,
    den_luc: datetime | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict[str, Any]:
    conds: list[str] = []
    params: dict[str, Any] = {}

    if action:
        conds.append("action = :action")
        params["action"] = action
    if staff_id:
        conds.append("staff_id = CAST(:staff_id AS uuid)")
        params["staff_id"] = staff_id
    if approval_id:
        conds.append("approval_id = CAST(:approval_id AS uuid)")
        params["approval_id"] = approval_id
    if target_type:
        conds.append("target_type = :target_type")
        params["target_type"] = target_type
    if target_ref:
        conds.append("target_ref ILIKE :target_ref")
        params["target_ref"] = f"%{target_ref}%"
    if source_service:
        conds.append("source_service = :source_service")
        params["source_service"] = source_service
    if tu_luc:
        conds.append("created_at >= :tu_luc")
        params["tu_luc"] = tu_luc
    if den_luc:
        conds.append("created_at <= :den_luc")
        params["den_luc"] = den_luc

    where_sql = f"WHERE {' AND '.join(conds)}" if conds else ""
    count_row = db.one(f"SELECT COUNT(*)::int AS total FROM audit_log {where_sql}", params)
    total = int(count_row["total"]) if count_row else 0
    offset = (page - 1) * page_size

    rows = db.many(
        f"""SELECT * FROM audit_log {where_sql}
            ORDER BY created_at DESC
            LIMIT :limit OFFSET :offset""",
        {**params, "limit": page_size, "offset": offset},
    )
    return {
        "items": [_dinh_dang_row(r) for r in rows],
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "total": total,
            "totalPages": max(1, math.ceil(total / page_size)) if total else 1,
        },
    }


def canh_bao_bat_thuong(
    window_hours: int = 24,
    *,
    severity: str | None = None,
    alert_type: str | None = None,
) -> dict[str, Any]:
    """UC-48: Quét 6 nhóm bất thường (hoàn tiền đột biến, tự duyệt/tự hoàn, sai MFA, callback lỗi, Agent/máy in)."""
    refund_spikes = db.many(
        """SELECT staff_id::text AS staff_id, COUNT(*)::int AS count, MAX(created_at) AS last_at
           FROM audit_log
           WHERE staff_id IS NOT NULL
             AND action IN ('REFUND_CREATED', 'REFUND_APPROVED', 'PRINT_REFUND', 'REFUND_ISSUED', 'PRINT_ERROR_MANUAL')
             AND created_at >= now() - make_interval(hours => :h)
           GROUP BY staff_id
           HAVING COUNT(*) >= :th
           ORDER BY count DESC""",
        {"h": window_hours, "th": settings.ALERT_REFUND_STAFF_24H_COUNT},
    )
    self_actions = db.many(
        """SELECT id::text AS id, staff_id::text AS staff_id, actor_ref, action, target_ref, ip_address, created_at
           FROM audit_log
           WHERE action IN ('SELF_REFUND_ATTEMPT', 'SELF_APPROVAL_ATTEMPT')
             AND created_at >= now() - make_interval(hours => :h)
           ORDER BY created_at DESC
           LIMIT 50""",
        {"h": window_hours},
    )
    mfa_spikes = db.many(
        """SELECT COALESCE(staff_id::text, actor_ref, ip_address, 'unknown') AS subject,
                  COUNT(*)::int AS count, MAX(created_at) AS last_at
           FROM audit_log
           WHERE action IN ('MFA_INVALID', 'MFA_FAILED')
             AND created_at >= now() - interval '1 hour'
           GROUP BY subject
           HAVING COUNT(*) >= :th
           ORDER BY count DESC""",
        {"th": settings.ALERT_MFA_FAIL_1H_COUNT},
    )
    failed_approvals = db.many(
        """SELECT id::text AS id, proposer_id::text AS proposer_id, reviewer_id::text AS reviewer_id,
                  action_type, target_ref, execution_error, decided_at
           FROM approval_request
           WHERE status = 'APPROVED' AND execution_status = 'FAILED'
           ORDER BY decided_at DESC NULLS LAST
           LIMIT 50"""
    )
    offline_agents = db.many(
        """SELECT id::text AS id, campus_id::text AS campus_id, version, last_seen
           FROM site_agent
           WHERE online = false
           ORDER BY last_seen DESC NULLS LAST
           LIMIT 50"""
    )
    error_printers = db.many(
        """SELECT p.id::text AS id, p.agent_id::text AS agent_id, a.campus_id::text AS campus_id,
                  p.qr_code, COALESCE(p.name, p.qr_code) AS name, p.status
           FROM printer p
           JOIN site_agent a ON a.id = p.agent_id
           WHERE p.status = 'ERROR'
           ORDER BY p.qr_code
           LIMIT 50"""
    )

    items: list[dict[str, Any]] = []
    for r in refund_spikes:
        items.append(
            {
                "type": "REFUND_BURST",
                "severity": "HIGH",
                "message": f"Nhân sự {r['staff_id']} thực hiện {r['count']} lượt hoàn tiền trong {window_hours} giờ",
                "data": {"staffId": r["staff_id"], "count": r["count"], "lastAt": r["last_at"]},
            }
        )
    for r in self_actions:
        items.append(
            {
                "type": r["action"],
                "severity": "HIGH",
                "message": f"Phát hiện thao tác bị chặn ({r['action']}) trên {r['target_ref']}",
                "data": {
                    "auditId": r["id"],
                    "staffId": r["staff_id"],
                    "actorRef": r["actor_ref"],
                    "targetRef": r["target_ref"],
                    "ip": r["ip_address"],
                    "createdAt": r["created_at"],
                },
            }
        )
    for r in mfa_spikes:
        items.append(
            {
                "type": "MFA_BRUTE_FORCE",
                "severity": "MEDIUM",
                "message": f"Phát hiện {r['count']} lần nhập sai TOTP trong 1 giờ từ {r['subject']}",
                "data": {"subject": r["subject"], "count": r["count"], "lastAt": r["last_at"]},
            }
        )
    for r in failed_approvals:
        items.append(
            {
                "type": "APPROVAL_EXECUTION_FAILED",
                "severity": "HIGH",
                "message": f"Phê duyệt {r['id']} ({r['action_type']}) đã APPROVED nhưng thực thi callback thất bại",
                "data": {
                    "approvalId": r["id"],
                    "actionType": r["action_type"],
                    "targetRef": r["target_ref"],
                    "executionError": r["execution_error"],
                    "decidedAt": r["decided_at"],
                },
            }
        )
    for r in offline_agents:
        items.append(
            {
                "type": "AGENT_OFFLINE",
                "severity": "HIGH",
                "message": f"Site Agent {r['id']} (cơ sở {r['campus_id']}) đang mất kết nối (offline)",
                "data": {
                    "agentId": r["id"],
                    "campusId": r["campus_id"],
                    "version": r["version"],
                    "lastSeen": r["last_seen"],
                },
            }
        )
    for r in error_printers:
        items.append(
            {
                "type": "PRINTER_ERROR",
                "severity": "MEDIUM",
                "message": f"Máy in {r['name']} ({r['qr_code']}) đang ở trạng thái ERROR",
                "data": {
                    "printerId": r["id"],
                    "agentId": r["agent_id"],
                    "campusId": r["campus_id"],
                    "qrCode": r["qr_code"],
                    "name": r["name"],
                    "status": r["status"],
                },
            }
        )

    if severity:
        sev = severity.strip().upper()
        items = [it for it in items if it["severity"] == sev]
    if alert_type:
        at = alert_type.strip().upper()
        items = [it for it in items if it["type"].upper() == at]

    return {"windowHours": window_hours, "total": len(items), "items": items}
