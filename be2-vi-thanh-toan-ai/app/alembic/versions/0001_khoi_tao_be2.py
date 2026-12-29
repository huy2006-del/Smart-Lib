"""Khởi tạo 20 bảng Pilot BE 2 + idempotency_record + trigger append-only (PostgreSQL 18).

Khớp DatabaseDiagram_ThuVien & ERD_ThuVien (không khóa ngoại chéo sang DB BE 1 theo CON-05;
bỏ 3 bảng ví nội bộ wallet/wallet_hold/topup ngoài phạm vi pilot PER_JOB theo CON-03).

Revision ID: 0001_khoi_tao_be2
Revises:
Create Date: 2026-12-27
"""
from alembic import op

revision = "0001_khoi_tao_be2"
down_revision = None
branch_labels = None
depends_on = None

SQL = r"""
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Nhóm 1: Bảng giá và Thanh toán
CREATE TABLE price_table (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    version     text        NOT NULL UNIQUE,
    valid_from  timestamptz NOT NULL,
    valid_to    timestamptz NULL,
    CONSTRAINT chk_price_table_valid_range CHECK (valid_to IS NULL OR valid_to > valid_from),
    CONSTRAINT excl_price_table_no_overlap EXCLUDE USING gist (
        tstzrange(valid_from, COALESCE(valid_to, 'infinity'::timestamptz), '[)') WITH &&
    )
);

CREATE TABLE price_rule (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    table_id      uuid          NOT NULL REFERENCES price_table(id) ON DELETE RESTRICT,
    reader_group  text          NOT NULL,
    paper_size    text          NOT NULL,
    color         boolean       NOT NULL,
    sides         integer       NOT NULL,
    unit_price    numeric(12,0) NOT NULL,
    CONSTRAINT chk_price_rule_sides CHECK (sides IN (1, 2)),
    CONSTRAINT chk_price_rule_unit_price CHECK (unit_price >= 0),
    CONSTRAINT uq_price_rule_combo UNIQUE (table_id, reader_group, paper_size, color, sides)
);

CREATE TABLE price_snapshot (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_id          uuid          NOT NULL REFERENCES price_rule(id) ON DELETE RESTRICT,
    user_id          uuid          NOT NULL,
    amount           numeric(12,0) NOT NULL,
    billable_sheets  integer       NOT NULL,
    expires_at       timestamptz   NOT NULL,
    used_at          timestamptz   NULL,
    CONSTRAINT chk_price_snapshot_amount CHECK (amount >= 0),
    CONSTRAINT chk_price_snapshot_sheets CHECK (billable_sheets >= 0)
);

CREATE TABLE payment (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id           uuid          NULL,
    fine_id          uuid          NULL,
    user_id          uuid          NULL,
    provider         text          NOT NULL,
    amount           numeric(12,0) NOT NULL,
    status           text          NOT NULL,
    idempotency_key  text          NOT NULL UNIQUE,
    provider_ref     text          NULL,
    created_at       timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT chk_payment_amount CHECK (amount > 0),
    CONSTRAINT chk_payment_status CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED', 'EXPIRED', 'UNMATCHED')),
    CONSTRAINT chk_payment_ref CHECK (
        (status = 'UNMATCHED' AND job_id IS NULL AND fine_id IS NULL)
        OR ((job_id IS NOT NULL) <> (fine_id IS NOT NULL))
    )
);

CREATE UNIQUE INDEX uq_payment_job_success
    ON payment (job_id) WHERE job_id IS NOT NULL AND status = 'SUCCESS';
CREATE UNIQUE INDEX uq_payment_fine_success
    ON payment (fine_id) WHERE fine_id IS NOT NULL AND status = 'SUCCESS';
CREATE UNIQUE INDEX uq_payment_job_pending
    ON payment (job_id) WHERE job_id IS NOT NULL AND status = 'PENDING';
CREATE UNIQUE INDEX uq_payment_fine_pending
    ON payment (fine_id) WHERE fine_id IS NOT NULL AND status = 'PENDING';

CREATE TABLE payment_notification (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id   uuid        NOT NULL REFERENCES payment(id) ON DELETE RESTRICT,
    event_key    text        NOT NULL UNIQUE,
    received_at  timestamptz NOT NULL DEFAULT now(),
    verified     boolean     NOT NULL DEFAULT false
);

-- Nhóm 2: Phê duyệt, Nhật ký kiểm toán, Hoàn tiền, Sổ cái & Đối soát
CREATE TABLE refund_limit (
    id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id    uuid          NOT NULL,
    per_action  numeric(12,0) NOT NULL,
    per_day     numeric(12,0) NOT NULL,
    valid_from  timestamptz   NOT NULL,
    CONSTRAINT chk_refund_limit_values CHECK (per_action >= 0 AND per_day >= per_action)
);

CREATE TABLE approval_request (
    id                uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    proposer_id       uuid          NOT NULL,
    reviewer_id       uuid          NULL,
    action_type       text          NOT NULL,
    target_ref        text          NOT NULL,
    reason            text          NOT NULL,
    amount            numeric(12,0) NULL,
    status            text          NOT NULL DEFAULT 'PENDING',
    campus_id         uuid          NULL,
    payload           jsonb         NULL,
    decision_note     text          NULL,
    decided_at        timestamptz   NULL,
    execution_status  text          NOT NULL DEFAULT 'NOT_STARTED',
    execution_error   text          NULL,
    executed_at       timestamptz   NULL,
    request_id        text          NULL,
    created_at        timestamptz   NOT NULL DEFAULT now(),
    updated_at        timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT chk_approval_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    CONSTRAINT chk_approval_amount CHECK (amount IS NULL OR amount >= 0),
    CONSTRAINT chk_approval_diff_reviewer CHECK (reviewer_id IS NULL OR reviewer_id <> proposer_id),
    CONSTRAINT chk_approval_execution_status CHECK (execution_status IN ('NOT_STARTED', 'SUCCEEDED', 'FAILED', 'SKIPPED'))
);

CREATE TABLE audit_log (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id         uuid        NULL,
    actor_ref        text        NULL,
    approval_id      uuid        NULL REFERENCES approval_request(id) ON DELETE RESTRICT,
    action           text        NOT NULL,
    target_ref       text        NOT NULL,
    target_type      text        NULL,
    target_id        text        NULL,
    before_data      jsonb       NULL,
    after_data       jsonb       NULL,
    ip_address       text        NULL,
    request_id       text        NULL,
    idempotency_key  text        NULL,
    source_service   text        NOT NULL DEFAULT 'BE2',
    created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_audit_log_idempotency_key
    ON audit_log (idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE refund (
    id           uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    approval_id  uuid          NULL UNIQUE REFERENCES approval_request(id) ON DELETE RESTRICT,
    payment_id   uuid          NOT NULL REFERENCES payment(id) ON DELETE RESTRICT,
    amount       numeric(12,0) NOT NULL,
    status       text          NOT NULL,
    reason       text          NOT NULL,
    created_at   timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT chk_refund_amount CHECK (amount > 0),
    CONSTRAINT chk_refund_status CHECK (status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'REJECTED', 'COMPLETED', 'FAILED'))
);

CREATE TABLE ledger_entry (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_id        uuid          NULL REFERENCES refund(id) ON DELETE RESTRICT,
    payment_id       uuid          NULL REFERENCES payment(id) ON DELETE RESTRICT,
    idempotency_key  text          NOT NULL UNIQUE,
    amount           numeric(12,0) NOT NULL,
    entry_type       text          NOT NULL,
    posted_at        timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE reconciliation_run (
    id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    business_date  date        NOT NULL,
    provider       text        NOT NULL,
    started_at     timestamptz NOT NULL DEFAULT now(),
    status         text        NOT NULL,
    CONSTRAINT chk_recon_run_status CHECK (status IN ('RUNNING', 'COMPLETED', 'FAILED'))
);

CREATE TABLE reconciliation_item (
    id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id     uuid          NULL REFERENCES payment(id) ON DELETE RESTRICT,
    ledger_id      uuid          NULL REFERENCES ledger_entry(id) ON DELETE RESTRICT,
    run_id         uuid          NOT NULL REFERENCES reconciliation_run(id) ON DELETE RESTRICT,
    provider_ref   text          NULL,
    mismatch_type  text          NOT NULL,
    amount         numeric(12,0) NOT NULL,
    status         text          NOT NULL,
    CONSTRAINT chk_recon_item_type CHECK (mismatch_type IN ('MATCHED', 'MISSING_IN_SYSTEM', 'MISSING_AT_PROVIDER', 'AMOUNT_DIFF')),
    CONSTRAINT chk_recon_item_status CHECK (status IN ('OPEN', 'RESOLVED', 'IGNORED'))
);

-- Nhóm 3: Máy in và Agent cơ sở
CREATE TABLE site_agent (
    id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    campus_id  uuid        NOT NULL,
    version    text        NOT NULL,
    last_seen  timestamptz NULL,
    online     boolean     NOT NULL DEFAULT false
);

CREATE TABLE printer (
    id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id        uuid    NOT NULL REFERENCES site_agent(id) ON DELETE RESTRICT,
    qr_code         text    NOT NULL UNIQUE,
    name            text    NULL,
    status          text    NOT NULL,
    supports_color  boolean NOT NULL DEFAULT false,
    supports_a3     boolean NOT NULL DEFAULT false,
    CONSTRAINT chk_printer_status CHECK (status IN ('READY', 'OFFLINE', 'MAINTENANCE', 'ERROR'))
);

-- Nhóm 4: Phiếu hỗ trợ tầng 1-2
CREATE TABLE support_ticket (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid        NOT NULL,
    job_id       uuid        NULL,
    payment_id   uuid        NULL REFERENCES payment(id) ON DELETE SET NULL,
    assignee_id  uuid        NULL,
    level        integer     NOT NULL DEFAULT 1,
    status       text        NOT NULL DEFAULT 'OPEN',
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_ticket_level CHECK (level IN (1, 2)),
    CONSTRAINT chk_ticket_status CHECK (status IN ('OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED'))
);

-- Nhóm 5: Trợ lý AI
CREATE TABLE chat_session (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL,
    started_at  timestamptz NOT NULL DEFAULT now(),
    ended_at    timestamptz NULL
);

CREATE TABLE answer (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id  uuid        NOT NULL REFERENCES chat_session(id) ON DELETE CASCADE,
    question    text        NOT NULL,
    response    text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE feedback (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    answer_id   uuid        NOT NULL UNIQUE REFERENCES answer(id) ON DELETE CASCADE,
    helpful     boolean     NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_document (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    title        text        NOT NULL,
    version      text        NOT NULL,
    valid_from   timestamptz NOT NULL,
    valid_to     timestamptz NULL,
    storage_key  text        NOT NULL,
    CONSTRAINT chk_ai_document_valid_range CHECK (valid_to IS NULL OR valid_to > valid_from)
);

CREATE TABLE answer_source (
    id           uuid  PRIMARY KEY DEFAULT gen_random_uuid(),
    answer_id    uuid  NOT NULL REFERENCES answer(id) ON DELETE CASCADE,
    document_id  uuid  NOT NULL REFERENCES ai_document(id) ON DELETE RESTRICT,
    CONSTRAINT uq_answer_source_pair UNIQUE (answer_id, document_id)
);

-- Hạ tầng chống trùng dùng chung BE 2
CREATE TABLE idempotency_record (
    scope          text        NOT NULL,
    idem_key       text        NOT NULL,
    request_hash   text        NOT NULL,
    status_code    integer     NOT NULL,
    response_body  jsonb       NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, idem_key)
);

-- Trigger append-only & khóa quyết định
CREATE OR REPLACE FUNCTION fn_audit_log_append_only()
RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'audit_log là nhật ký chỉ ghi thêm (append-only), không được phép sửa';
    END IF;
    IF TG_OP = 'DELETE' AND OLD.created_at >= (now() - interval '24 months') THEN
        RAISE EXCEPTION 'audit_log chưa quá thời hạn lưu 24 tháng, không được phép xóa';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_log_append_only
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION fn_audit_log_append_only();

CREATE OR REPLACE FUNCTION fn_ledger_entry_append_only()
RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'ledger_entry là sổ cái chỉ ghi thêm (append-only), không được phép sửa';
    END IF;
    IF TG_OP = 'DELETE' AND OLD.posted_at >= (now() - interval '10 years') THEN
        RAISE EXCEPTION 'ledger_entry chưa quá thời hạn lưu 10 năm (Luật Kế toán), không được phép xóa';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_ledger_entry_append_only
    BEFORE UPDATE OR DELETE ON ledger_entry
    FOR EACH ROW EXECUTE FUNCTION fn_ledger_entry_append_only();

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

CREATE TRIGGER trg_approval_request_guard
    BEFORE UPDATE ON approval_request
    FOR EACH ROW EXECUTE FUNCTION fn_approval_request_guard();

-- Chỉ mục tối ưu truy vấn
CREATE INDEX idx_audit_log_created_at ON audit_log (created_at DESC);
CREATE INDEX idx_audit_log_action_created ON audit_log (action, created_at DESC);
CREATE INDEX idx_audit_log_staff_created ON audit_log (staff_id, created_at DESC) WHERE staff_id IS NOT NULL;
CREATE INDEX idx_audit_log_approval ON audit_log (approval_id) WHERE approval_id IS NOT NULL;
CREATE INDEX idx_audit_log_target_ref ON audit_log (target_ref);
CREATE INDEX idx_audit_log_source ON audit_log (source_service, created_at DESC);

CREATE INDEX idx_approval_status_created ON approval_request (status, created_at DESC);
CREATE INDEX idx_approval_proposer_created ON approval_request (proposer_id, created_at DESC);
CREATE INDEX idx_approval_action_status ON approval_request (action_type, status);
CREATE INDEX idx_approval_target_ref ON approval_request (target_ref);

CREATE INDEX idx_payment_user_created ON payment (user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX idx_chat_session_user ON chat_session (user_id, started_at DESC);
CREATE INDEX idx_support_ticket_user ON support_ticket (user_id, created_at DESC);
CREATE INDEX idx_price_snapshot_user ON price_snapshot (user_id);
CREATE INDEX idx_idempotency_created ON idempotency_record (created_at);
"""

BANG = [
    "idempotency_record",
    "answer_source",
    "ai_document",
    "feedback",
    "answer",
    "chat_session",
    "support_ticket",
    "printer",
    "site_agent",
    "reconciliation_item",
    "reconciliation_run",
    "ledger_entry",
    "refund",
    "audit_log",
    "approval_request",
    "refund_limit",
    "payment_notification",
    "payment",
    "price_snapshot",
    "price_rule",
    "price_table",
]


def upgrade():
    op.execute(SQL)


def downgrade():
    for t in BANG:
        op.execute(f"DROP TABLE IF EXISTS {t} CASCADE")
    op.execute("DROP FUNCTION IF EXISTS fn_audit_log_append_only() CASCADE")
    op.execute("DROP FUNCTION IF EXISTS fn_ledger_entry_append_only() CASCADE")
    op.execute("DROP FUNCTION IF EXISTS fn_approval_request_guard() CASCADE")
