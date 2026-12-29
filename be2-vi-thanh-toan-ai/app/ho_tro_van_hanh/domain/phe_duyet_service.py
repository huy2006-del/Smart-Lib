"""Nghiệp vụ Phê duyệt chung (UC-34, UC-43, SQ-07): cấm tự duyệt, thực thi và chạy lại callback."""

from __future__ import annotations

import inspect
import json
import math
from typing import Any

from app.chung.be1_client import Be1Client, be1_client
from app.chung.phe_duyet_registry import get_approval_handler
from app.core.bao_mat import AuthUser
from app.core.db import db
from app.core.loi import AppError
from app.ho_tro_van_hanh.domain import audit_service

FINANCIAL_ACTION_TYPES = frozenset(
    {
        "REFUND_OVER_LIMIT",
        "REFUND_NO_ERROR_LOG",
        "WAIVE_FINE",
        "UNMATCHED_PAYMENT_ASSIGN",
    }
)

ACCOUNTANT_ALLOWED_ACTIONS = frozenset(
    {
        "REFUND_OVER_LIMIT",
        "REFUND_NO_ERROR_LOG",
        "UNMATCHED_PAYMENT_ASSIGN",
    }
)


def vai_tro_duoc_duyet(role: str | None, action_type: str) -> bool:
    if role == "ADMIN":
        return True
    if role == "ACCOUNTANT" and action_type in ACCOUNTANT_ALLOWED_ACTIONS:
        return True
    return False


def _dinh_dang_approval(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(r["id"]),
        "proposerId": str(r["proposer_id"]),
        "reviewerId": str(r["reviewer_id"]) if r.get("reviewer_id") else None,
        "actionType": r["action_type"],
        "targetRef": r["target_ref"],
        "reason": r["reason"],
        "amount": r["amount"],
        "status": r["status"],
        "campusId": str(r["campus_id"]) if r.get("campus_id") else None,
        "payload": r.get("payload"),
        "decisionNote": r.get("decision_note"),
        "decidedAt": r.get("decided_at"),
        "executionStatus": r.get("execution_status", "NOT_STARTED"),
        "executionError": r.get("execution_error"),
        "executedAt": r.get("executed_at"),
        "requestId": r.get("request_id"),
        "createdAt": r["created_at"],
        "updatedAt": r["updated_at"],
    }


def tao_de_xuat(
    *,
    action_type: str,
    target_ref: str,
    reason: str,
    amount: int | None = None,
    campus_id: str | None = None,
    payload: dict[str, Any] | None = None,
    proposer_id_override: str | None = None,
    user: AuthUser | None = None,
    is_internal_service: bool = False,
    request_id: str | None = None,
    ip: str | None = None,
) -> dict[str, Any]:
    """UC-34: Tạo đề xuất cần duyệt kèm ghi audit_log trong cùng 1 transaction."""
    proposer_id = proposer_id_override if is_internal_service else (user.id if user else None)
    if not proposer_id:
        raise AppError(400, "PROPOSER_ID_REQUIRED", "Thiếu định danh người đề xuất (proposerId)")

    if not is_internal_service and user and user.role == "LIBRARIAN":
        if campus_id and user.campus_ids and campus_id not in user.campus_ids:
            raise AppError(403, "CAMPUS_SCOPE_VIOLATION", "Thủ thư không được tạo đề xuất cho cơ sở khác")

    if action_type in FINANCIAL_ACTION_TYPES and amount is None:
        raise AppError(400, "AMOUNT_REQUIRED", f"Loại đề xuất {action_type} bắt buộc có số tiền (amount)")

    with db.atomic():
        row = db.one(
            """INSERT INTO approval_request (
                   proposer_id, action_type, target_ref, reason, amount,
                   status, campus_id, payload, request_id
               )
               VALUES (
                   CAST(:proposer_id AS uuid), :action_type, :target_ref, :reason, :amount,
                   'PENDING', CAST(:campus_id AS uuid), CAST(:payload AS jsonb), :request_id
               )
               RETURNING *""",
            {
                "proposer_id": proposer_id,
                "action_type": action_type,
                "target_ref": target_ref,
                "reason": reason,
                "amount": amount,
                "campus_id": campus_id,
                "payload": json.dumps(payload, default=str) if payload is not None else None,
                "request_id": request_id,
            },
        )
        assert row is not None
        created = _dinh_dang_approval(row)
        audit_service.ghi_nhat_ky(
            staff_id=proposer_id,
            approval_id=created["id"],
            action="APPROVAL_CREATED",
            target_ref=created["targetRef"],
            target_type="approval_request",
            target_id=created["id"],
            after={
                "actionType": created["actionType"],
                "amount": created["amount"],
                "status": created["status"],
                "reason": created["reason"],
            },
            ip=ip,
            request_id=request_id,
            source_service="BE1" if is_internal_service else "BE2",
        )
        return created


def danh_sach_de_xuat(
    *,
    user: AuthUser,
    status: str | None = None,
    action_type: str | None = None,
    proposer_id: str | None = None,
    campus_id: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict[str, Any]:
    conds: list[str] = []
    params: dict[str, Any] = {}

    if user.role == "LIBRARIAN":
        conds.append("proposer_id = CAST(:restrict_proposer AS uuid)")
        params["restrict_proposer"] = user.id
    elif proposer_id:
        conds.append("proposer_id = CAST(:proposer_id AS uuid)")
        params["proposer_id"] = proposer_id

    if status:
        conds.append("status = :status")
        params["status"] = status
    if action_type:
        conds.append("action_type = :action_type")
        params["action_type"] = action_type
    if campus_id:
        conds.append("campus_id = CAST(:campus_id AS uuid)")
        params["campus_id"] = campus_id

    where_sql = f"WHERE {' AND '.join(conds)}" if conds else ""
    count_row = db.one(f"SELECT COUNT(*)::int AS total FROM approval_request {where_sql}", params)
    total = int(count_row["total"]) if count_row else 0
    offset = (page - 1) * page_size

    rows = db.many(
        f"""SELECT * FROM approval_request {where_sql}
            ORDER BY created_at DESC
            LIMIT :limit OFFSET :offset""",
        {**params, "limit": page_size, "offset": offset},
    )
    return {
        "items": [_dinh_dang_approval(r) for r in rows],
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "total": total,
            "totalPages": max(1, math.ceil(total / page_size)) if total else 1,
        },
    }


def chi_tiet_de_xuat(approval_id: str, *, user: AuthUser | None, is_internal_service: bool = False) -> dict[str, Any]:
    row = db.one("SELECT * FROM approval_request WHERE id = CAST(:id AS uuid)", {"id": approval_id})
    if not row:
        raise AppError(404, "APPROVAL_NOT_FOUND", "Không tìm thấy yêu cầu phê duyệt")
    item = _dinh_dang_approval(row)
    if not is_internal_service and user and user.role == "LIBRARIAN" and item["proposerId"] != user.id:
        raise AppError(403, "FORBIDDEN", "Bạn chỉ được xem đề xuất của chính mình")
    return item


def _cap_nhat_ket_qua_thuc_thi(approval_id: str, status: str, error: str | None = None) -> dict[str, Any]:
    row = db.one(
        """UPDATE approval_request
           SET execution_status = :st,
               execution_error = :err,
               executed_at = CASE WHEN :st IN ('SUCCEEDED', 'FAILED', 'SKIPPED') THEN now() ELSE executed_at END
           WHERE id = CAST(:id AS uuid)
           RETURNING *""",
        {"id": approval_id, "st": status, "err": error},
    )
    assert row is not None
    return _dinh_dang_approval(row)


def _goi_local_handler(
    handler: Any,
    approval: dict[str, Any],
    reviewer_id: str,
    request_id: str | None,
) -> Any:
    """Hỗ trợ cả chữ ký 3 tham số `(approval, reviewer_id, request_id)` lẫn 1 tham số `(approval)`."""
    try:
        params = list(inspect.signature(handler).parameters.values())
    except (TypeError, ValueError):
        return handler(approval, reviewer_id, request_id)
    has_varargs = any(p.kind == inspect.Parameter.VAR_POSITIONAL for p in params)
    positional = [
        p for p in params if p.kind in (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD)
    ]
    if not has_varargs and len(positional) == 1:
        return handler(approval)
    return handler(approval, reviewer_id, request_id)


def _thuc_thi_callback(
    approval: dict[str, Any],
    *,
    reviewer_id: str,
    request_id: str | None = None,
    ip: str | None = None,
    client: Be1Client | None = None,
) -> dict[str, Any]:
    be1 = client or be1_client
    payload = approval.get("payload") or {}
    local_handler = get_approval_handler(approval["actionType"])
    is_sq07_be1 = (
        local_handler is None
        and bool(payload.get("notifyBe1Refund"))
        and bool(payload.get("jobId"))
        and str(approval["actionType"]).startswith("REFUND_")
    )
    callback_path = (
        payload.get("callbackPath")
        if (local_handler is None and not is_sq07_be1 and payload.get("targetService") == "BE1")
        else None
    )

    if local_handler is None and not is_sq07_be1 and not callback_path:
        return _cap_nhat_ket_qua_thuc_thi(approval["id"], "SKIPPED")

    idem_key = f"approval:{approval['id']}"
    try:
        if local_handler is not None:
            _goi_local_handler(local_handler, approval, reviewer_id, request_id)
        elif is_sq07_be1:
            be1.record_print_job_refund(
                str(payload["jobId"]),
                amount=approval["amount"],
                reason=approval["reason"],
                requested_by=approval["proposerId"],
                approved_by=reviewer_id,
                idempotency_key=idem_key,
                request_id=request_id,
            )
        elif callback_path:
            be1.post_internal_callback(
                str(callback_path),
                {
                    "approvalId": approval["id"],
                    "actionType": approval["actionType"],
                    "targetRef": approval["targetRef"],
                    "amount": approval["amount"],
                    "proposerId": approval["proposerId"],
                    "reviewerId": reviewer_id,
                    "payload": payload,
                },
                idempotency_key=idem_key,
                request_id=request_id,
            )

        updated = _cap_nhat_ket_qua_thuc_thi(approval["id"], "SUCCEEDED")
        audit_service.ghi_nhat_ky(
            staff_id=reviewer_id,
            approval_id=updated["id"],
            action="APPROVAL_EXECUTED",
            target_ref=updated["targetRef"],
            target_type="approval_request",
            target_id=updated["id"],
            after={"executionStatus": "SUCCEEDED"},
            ip=ip,
            request_id=request_id,
            source_service="BE2",
        )
        return updated
    except Exception as exc:
        err_msg = getattr(exc, "message", None) or str(exc) or "Lỗi thực thi callback"
        updated = _cap_nhat_ket_qua_thuc_thi(approval["id"], "FAILED", err_msg)
        audit_service.ghi_nhat_ky(
            staff_id=reviewer_id,
            approval_id=updated["id"],
            action="APPROVAL_EXECUTION_FAILED",
            target_ref=updated["targetRef"],
            target_type="approval_request",
            target_id=updated["id"],
            after={"executionStatus": "FAILED", "error": err_msg},
            ip=ip,
            request_id=request_id,
            source_service="BE2",
        )
        return updated


def quyet_dinh_de_xuat(
    approval_id: str,
    *,
    decision: str,
    note: str | None = None,
    reviewer_id_override: str | None = None,
    reviewer_role_override: str | None = None,
    user: AuthUser | None = None,
    is_internal_service: bool = False,
    request_id: str | None = None,
    ip: str | None = None,
    client: Be1Client | None = None,
) -> dict[str, Any]:
    """UC-43 / SQ-07: Duyệt hoặc từ chối đề xuất, chặn tuyệt đối tự duyệt và ghi SELF_APPROVAL_ATTEMPT."""
    reviewer_id = reviewer_id_override if is_internal_service else (user.id if user else None)
    reviewer_role = reviewer_role_override if is_internal_service else (user.role if user else None)
    if not reviewer_id or not reviewer_role:
        raise AppError(400, "REVIEWER_REQUIRED", "Thiếu thông tin người duyệt (reviewerId / reviewerRole)")

    self_blocked = False
    updated: dict[str, Any] | None = None

    with db.atomic():
        row = db.one("SELECT * FROM approval_request WHERE id = CAST(:id AS uuid) FOR UPDATE", {"id": approval_id})
        if not row:
            raise AppError(404, "APPROVAL_NOT_FOUND", "Không tìm thấy yêu cầu phê duyệt")
        existing = _dinh_dang_approval(row)

        if existing["status"] != "PENDING":
            raise AppError(
                409,
                "APPROVAL_NOT_PENDING",
                f"Yêu cầu phê duyệt đã ở trạng thái {existing['status']}, không thể quyết định lại",
            )
        if not vai_tro_duoc_duyet(reviewer_role, existing["actionType"]):
            raise AppError(
                403,
                "FORBIDDEN",
                f"Vai trò {reviewer_role} không có quyền duyệt loại {existing['actionType']}",
            )

        if existing["proposerId"] == reviewer_id:
            audit_service.ghi_nhat_ky(
                staff_id=reviewer_id,
                approval_id=existing["id"],
                action="SELF_APPROVAL_ATTEMPT",
                target_ref=existing["targetRef"],
                target_type="approval_request",
                target_id=existing["id"],
                after={"actionType": existing["actionType"], "attemptedDecision": decision},
                ip=ip,
                request_id=request_id,
                source_service="BE1" if is_internal_service else "BE2",
            )
            self_blocked = True
        else:
            upd_row = db.one(
                """UPDATE approval_request
                   SET status = :st,
                       reviewer_id = CAST(:rid AS uuid),
                       decision_note = :note,
                       decided_at = now()
                   WHERE id = CAST(:id AS uuid)
                   RETURNING *""",
                {"id": approval_id, "st": decision, "rid": reviewer_id, "note": note},
            )
            assert upd_row is not None
            updated = _dinh_dang_approval(upd_row)
            audit_service.ghi_nhat_ky(
                staff_id=reviewer_id,
                approval_id=updated["id"],
                action="APPROVAL_APPROVED" if decision == "APPROVED" else "APPROVAL_REJECTED",
                target_ref=updated["targetRef"],
                target_type="approval_request",
                target_id=updated["id"],
                before={"status": existing["status"]},
                after={"status": updated["status"], "note": updated["decisionNote"], "amount": updated["amount"]},
                ip=ip,
                request_id=request_id,
                source_service="BE1" if is_internal_service else "BE2",
            )

    if self_blocked:
        raise AppError(403, "SELF_APPROVAL_FORBIDDEN", "Người đề xuất không được tự phê duyệt yêu cầu của chính mình")

    assert updated is not None
    if updated["status"] == "APPROVED":
        updated = _thuc_thi_callback(updated, reviewer_id=reviewer_id, request_id=request_id, ip=ip, client=client)
    return updated


def thu_lai_thuc_thi(
    approval_id: str,
    *,
    user: AuthUser | None = None,
    is_internal_service: bool = False,
    request_id: str | None = None,
    ip: str | None = None,
    client: Be1Client | None = None,
) -> dict[str, Any]:
    with db.atomic():
        row = db.one("SELECT * FROM approval_request WHERE id = CAST(:id AS uuid) FOR UPDATE", {"id": approval_id})
        if not row:
            raise AppError(404, "APPROVAL_NOT_FOUND", "Không tìm thấy yêu cầu phê duyệt")
        item = _dinh_dang_approval(row)

        if not is_internal_service:
            if not user or not vai_tro_duoc_duyet(user.role, item["actionType"]):
                role_label = user.role if user else "UNKNOWN"
                raise AppError(
                    403,
                    "FORBIDDEN",
                    f"Vai trò {role_label} không có quyền thực thi lại loại {item['actionType']}",
                )

        if item["status"] != "APPROVED":
            raise AppError(409, "APPROVAL_NOT_APPROVED", "Chỉ được thử chạy lại callback cho đề xuất đã APPROVED")
        if item["executionStatus"] == "SUCCEEDED":
            raise AppError(409, "ALREADY_EXECUTED", "Callback của đề xuất này đã thực thi thành công trước đó")

    reviewer_id = item["reviewerId"] or (user.id if user else item["proposerId"])
    result: dict[str, Any] | None = None

    def _run() -> None:
        nonlocal result
        result = _thuc_thi_callback(
            item,
            reviewer_id=reviewer_id,
            request_id=request_id,
            ip=ip,
            client=client,
        )

    if not db.with_job_lock(f"approval-exec:{approval_id}", _run):
        raise AppError(409, "EXECUTION_IN_PROGRESS", "Callback của đề xuất này đang được thực thi")
    assert result is not None
    return result


def huy_de_xuat(
    approval_id: str,
    *,
    note: str | None,
    user: AuthUser,
    request_id: str | None = None,
    ip: str | None = None,
) -> dict[str, Any]:
    with db.atomic():
        row = db.one("SELECT * FROM approval_request WHERE id = CAST(:id AS uuid) FOR UPDATE", {"id": approval_id})
        if not row:
            raise AppError(404, "APPROVAL_NOT_FOUND", "Không tìm thấy yêu cầu phê duyệt")
        existing = _dinh_dang_approval(row)
        if existing["status"] != "PENDING":
            raise AppError(
                409,
                "APPROVAL_NOT_PENDING",
                f"Chỉ được hủy đề xuất đang PENDING (hiện: {existing['status']})",
            )
        if user.role != "ADMIN" and existing["proposerId"] != user.id:
            raise AppError(403, "FORBIDDEN", "Chỉ người tạo hoặc quản trị viên mới được hủy đề xuất")

        upd_row = db.one(
            """UPDATE approval_request
               SET status = 'CANCELLED',
                   decision_note = :note,
                   decided_at = now()
               WHERE id = CAST(:id AS uuid)
               RETURNING *""",
            {"id": approval_id, "note": note},
        )
        assert upd_row is not None
        updated = _dinh_dang_approval(upd_row)
        audit_service.ghi_nhat_ky(
            staff_id=user.id,
            approval_id=updated["id"],
            action="APPROVAL_CANCELLED",
            target_ref=updated["targetRef"],
            target_type="approval_request",
            target_id=updated["id"],
            before={"status": existing["status"]},
            after={"status": updated["status"], "note": updated["decisionNote"]},
            ip=ip,
            request_id=request_id,
            source_service="BE2",
        )
        return updated
