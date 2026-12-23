-- ============================================================================
-- Smart-Lib BE 2 — Migration 002: Mở rộng tương thích BE 1 + Bảo vệ dữ liệu
-- 1) Tương thích payload POST /audit-logs từ be1-thu-vien-in-an (fake.py / http.py):
--    { actorId, action, targetType, targetId, before, after, ip }
-- 2) Bổ sung metadata vận hành cho approval_request (callback, decision_note, timestamps)
-- 3) Bổ sung printer.name (tương thích MAY_IN_MAU của BE 1) và payment.user_id (UC-22/49)
-- 4) Bảng tiện ích idempotency_record dùng chung cho các phân hệ TV1–TV4
-- 5) Trigger PostgreSQL bắt buộc chỉ ghi thêm (append-only) cho audit_log & ledger_entry
-- 6) Chỉ mục tối ưu truy vấn đạt NFR-PERF-01 (p95 < 500ms)
-- ============================================================================

-- 1) audit_log: giữ nguyên 6 cột ERD + thêm cột tương thích BE 1 & truy vết request_id
ALTER TABLE audit_log
    ADD COLUMN IF NOT EXISTS actor_ref      text        NULL,
    ADD COLUMN IF NOT EXISTS target_type    text        NULL,
    ADD COLUMN IF NOT EXISTS target_id      text        NULL,
    ADD COLUMN IF NOT EXISTS before_data    jsonb       NULL,
    ADD COLUMN IF NOT EXISTS after_data     jsonb       NULL,
    ADD COLUMN IF NOT EXISTS ip_address     text        NULL,
    ADD COLUMN IF NOT EXISTS request_id     text        NULL,
    ADD COLUMN IF NOT EXISTS source_service text        NOT NULL DEFAULT 'BE2';

-- 2) approval_request: metadata cho quy trình duyệt & thực thi callback
ALTER TABLE approval_request
    ADD COLUMN IF NOT EXISTS campus_id         uuid        NULL,
    ADD COLUMN IF NOT EXISTS payload           jsonb       NULL,
    ADD COLUMN IF NOT EXISTS decision_note     text        NULL,
    ADD COLUMN IF NOT EXISTS decided_at        timestamptz NULL,
    ADD COLUMN IF NOT EXISTS execution_status  text        NOT NULL DEFAULT 'NOT_STARTED',
    ADD COLUMN IF NOT EXISTS execution_error   text        NULL,
    ADD COLUMN IF NOT EXISTS executed_at       timestamptz NULL,
    ADD COLUMN IF NOT EXISTS request_id        text        NULL,
    ADD COLUMN IF NOT EXISTS created_at        timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at        timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_approval_execution_status'
    ) THEN
        ALTER TABLE approval_request
            ADD CONSTRAINT chk_approval_execution_status
            CHECK (execution_status IN ('NOT_STARTED', 'SUCCEEDED', 'FAILED', 'SKIPPED'));
    END IF;
END $$;

-- 3) printer.name & payment.user_id (hỗ trợ hợp đồng BE 1 & UC-22/49 quyền dữ liệu cá nhân)
ALTER TABLE printer
    ADD COLUMN IF NOT EXISTS name text NULL;

ALTER TABLE payment
    ADD COLUMN IF NOT EXISTS user_id uuid NULL;

-- 4) Bảng lưu khóa idempotency dùng chung cho các thao tác ghi giữa BE 1 <-> BE 2
CREATE TABLE IF NOT EXISTS idempotency_record (
    scope         text        NOT NULL,
    idem_key      text        NOT NULL,
    request_hash  text        NOT NULL,
    status_code   integer     NOT NULL,
    response_body jsonb       NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, idem_key)
);

-- 5) Append-only triggers (CON-08, FR-48.1, Luật Kế toán)
CREATE OR REPLACE FUNCTION fn_audit_log_append_only()
RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'audit_log là nhật ký chỉ ghi thêm (append-only), không được phép sửa (UPDATE)';
    END IF;
    -- Chỉ cho phép JOB-06 xóa bản ghi audit_log quá hạn lưu trữ 24 tháng (SRS §5.3)
    IF TG_OP = 'DELETE' AND OLD.created_at >= (now() - interval '24 months') THEN
        RAISE EXCEPTION 'audit_log chưa quá thời hạn lưu 24 tháng, không được phép xóa (DELETE)';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_append_only ON audit_log;
CREATE TRIGGER trg_audit_log_append_only
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION fn_audit_log_append_only();

CREATE OR REPLACE FUNCTION fn_ledger_entry_append_only()
RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'ledger_entry là sổ cái chỉ ghi thêm (append-only), không được phép sửa (UPDATE)';
    END IF;
    -- Luật Kế toán: giữ tối thiểu 10 năm
    IF TG_OP = 'DELETE' AND OLD.posted_at >= (now() - interval '10 years') THEN
        RAISE EXCEPTION 'ledger_entry chưa quá thời hạn lưu 10 năm (Luật Kế toán), không được phép xóa';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_entry_append_only ON ledger_entry;
CREATE TRIGGER trg_ledger_entry_append_only
    BEFORE UPDATE OR DELETE ON ledger_entry
    FOR EACH ROW EXECUTE FUNCTION fn_ledger_entry_append_only();

-- Trigger tự cập nhật updated_at và chặn chuyển trạng thái sai cho approval_request
CREATE OR REPLACE FUNCTION fn_approval_request_guard()
RETURNS trigger AS $$
BEGIN
    IF OLD.status IN ('APPROVED', 'REJECTED', 'CANCELLED') THEN
        IF NEW.status <> OLD.status
           OR NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id
           OR NEW.proposer_id <> OLD.proposer_id
           OR NEW.amount IS DISTINCT FROM OLD.amount THEN
            RAISE EXCEPTION 'Không được thay đổi quyết định của approval_request đã chốt (status=%)', OLD.status;
        END IF;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_approval_request_guard ON approval_request;
CREATE TRIGGER trg_approval_request_guard
    BEFORE UPDATE ON approval_request
    FOR EACH ROW EXECUTE FUNCTION fn_approval_request_guard();

-- 6) Chỉ mục phục vụ tra cứu nhanh & cảnh báo bất thường
CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_action_created ON audit_log (action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_staff_created ON audit_log (staff_id, created_at DESC) WHERE staff_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_log_approval ON audit_log (approval_id) WHERE approval_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_log_target_ref ON audit_log (target_ref);
CREATE INDEX IF NOT EXISTS idx_audit_log_source ON audit_log (source_service, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_approval_status_created ON approval_request (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approval_proposer_created ON approval_request (proposer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approval_action_status ON approval_request (action_type, status);
CREATE INDEX IF NOT EXISTS idx_approval_target_ref ON approval_request (target_ref);

CREATE INDEX IF NOT EXISTS idx_payment_user_created ON payment (user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_session_user ON chat_session (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_ticket_user ON support_ticket (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_price_snapshot_user ON price_snapshot (user_id);
