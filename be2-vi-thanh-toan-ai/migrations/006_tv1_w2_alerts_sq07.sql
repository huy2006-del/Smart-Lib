-- ============================================================================
-- Smart-Lib BE 2 — Migration 006 (TV1 Tuần 2):
-- 1) Bổ sung cột idempotency_key & partial unique index cho audit_log (khớp auditRepo.js)
-- 2) Bảng security_alert phục vụ vòng đời cảnh báo an ninh UC-48 (OPEN -> ACKNOWLEDGED -> RESOLVED)
-- 3) Chỉ mục tối ưu truy vấn cảnh báo & quét SQ-07 approval_request FAILED
-- ============================================================================

ALTER TABLE audit_log
    ADD COLUMN IF NOT EXISTS idempotency_key text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_audit_log_idempotency_key
    ON audit_log (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS security_alert (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    alert_type       text        NOT NULL,
    severity         text        NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    dedup_key        text        NOT NULL UNIQUE,
    message          text        NOT NULL,
    payload          jsonb       NOT NULL DEFAULT '{}'::jsonb,
    status           text        NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
    acknowledged_by  uuid        NULL,
    acknowledged_at  timestamptz NULL,
    resolved_by      uuid        NULL,
    resolved_at      timestamptz NULL,
    resolution_note  text        NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_security_alert_status_severity_created
    ON security_alert (status, severity, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_alert_type_created
    ON security_alert (alert_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_approval_request_approved_failed
    ON approval_request (status, execution_status)
    WHERE status = 'APPROVED' AND execution_status = 'FAILED';
