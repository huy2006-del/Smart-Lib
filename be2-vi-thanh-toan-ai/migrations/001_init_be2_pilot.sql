-- ============================================================================
-- Smart-Lib BE 2 — Migration 001: 20 bảng Pilot (PostgreSQL 18)
-- Khớp chính xác DatabaseDiagram_ThuVien.pdf (119 cột, 17 khóa ngoại nội bộ)
-- & ERD_ThuVien.pdf (3.4a–3.4d, 3.5a–3.5c).
--
-- Lưu ý CON-05: Không tạo khóa ngoại chéo sang DB BE 1.
-- Các cột tham chiếu R01–R17 (trừ R07, R12 của ví nội bộ) chỉ lưu UUID & kiểm qua API.
-- Ba bảng ví nội bộ (wallet, wallet_hold, topup) ngoài phạm vi pilot PER_JOB.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ----------------------------------------------------------------------------
-- Nhóm 1: Giá và thanh toán (9 bảng)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS price_table (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    version     text        NOT NULL UNIQUE,
    valid_from  timestamptz NOT NULL,
    valid_to    timestamptz NULL,
    CONSTRAINT chk_price_table_valid_range CHECK (valid_to IS NULL OR valid_to > valid_from),
    CONSTRAINT excl_price_table_no_overlap EXCLUDE USING gist (
        tstzrange(valid_from, COALESCE(valid_to, 'infinity'::timestamptz), '[)') WITH &&
    )
);

CREATE TABLE IF NOT EXISTS price_rule (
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

CREATE TABLE IF NOT EXISTS price_snapshot (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_id          uuid          NOT NULL REFERENCES price_rule(id) ON DELETE RESTRICT,
    user_id          uuid          NOT NULL, -- R05 -> BE1 app_user.id
    amount           numeric(12,0) NOT NULL,
    billable_sheets  integer       NOT NULL,
    expires_at       timestamptz   NOT NULL,
    used_at          timestamptz   NULL,
    CONSTRAINT chk_price_snapshot_amount CHECK (amount >= 0),
    CONSTRAINT chk_price_snapshot_sheets CHECK (billable_sheets >= 0)
);

CREATE TABLE IF NOT EXISTS payment (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id           uuid          NULL, -- R10 -> BE1 print_job.id
    fine_id          uuid          NULL, -- R09 -> BE1 fine.id
    provider         text          NOT NULL,
    amount           numeric(12,0) NOT NULL,
    status           text          NOT NULL,
    idempotency_key  text          NOT NULL UNIQUE,
    provider_ref     text          NULL,
    created_at       timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT chk_payment_amount CHECK (amount > 0),
    CONSTRAINT chk_payment_status CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED', 'EXPIRED', 'UNMATCHED')),
    -- PER_JOB: mỗi giao dịch gắn đúng 1 lệnh in HOẶC 1 khoản phạt (trừ UNMATCHED chờ kế toán gán)
    CONSTRAINT chk_payment_ref CHECK (
        (status = 'UNMATCHED' AND job_id IS NULL AND fine_id IS NULL)
        OR ((job_id IS NOT NULL) <> (fine_id IS NOT NULL))
    )
);

-- BR-18: Mỗi lệnh in / khoản phạt tối đa 1 giao dịch SUCCESS; FR-15.1: tối đa 1 giao dịch PENDING
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_job_success
    ON payment (job_id) WHERE job_id IS NOT NULL AND status = 'SUCCESS';
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_fine_success
    ON payment (fine_id) WHERE fine_id IS NOT NULL AND status = 'SUCCESS';
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_job_pending
    ON payment (job_id) WHERE job_id IS NOT NULL AND status = 'PENDING';
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_fine_pending
    ON payment (fine_id) WHERE fine_id IS NOT NULL AND status = 'PENDING';

CREATE TABLE IF NOT EXISTS payment_notification (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id   uuid        NOT NULL REFERENCES payment(id) ON DELETE RESTRICT,
    event_key    text        NOT NULL UNIQUE,
    received_at  timestamptz NOT NULL DEFAULT now(),
    verified     boolean     NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- Nhóm 2: Hỗ trợ và kiểm toán (đặt approval_request trước refund vì có FK)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS refund_limit (
    id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id    uuid          NOT NULL, -- R16 -> BE1 staff_account.id
    per_action  numeric(12,0) NOT NULL,
    per_day     numeric(12,0) NOT NULL,
    valid_from  timestamptz   NOT NULL,
    CONSTRAINT chk_refund_limit_values CHECK (per_action >= 0 AND per_day >= per_action)
);

CREATE TABLE IF NOT EXISTS approval_request (
    id           uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    proposer_id  uuid          NOT NULL, -- R13 -> BE1 staff_account.id
    reviewer_id  uuid          NULL,     -- R14 -> BE1 staff_account.id
    action_type  text          NOT NULL,
    target_ref   text          NOT NULL,
    reason       text          NOT NULL,
    amount       numeric(12,0) NULL,
    status       text          NOT NULL DEFAULT 'PENDING',
    CONSTRAINT chk_approval_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    CONSTRAINT chk_approval_amount CHECK (amount IS NULL OR amount >= 0),
    -- FR-43.1: Người đề xuất và người duyệt phải khác nhau
    CONSTRAINT chk_approval_diff_reviewer CHECK (reviewer_id IS NULL OR reviewer_id <> proposer_id)
);

CREATE TABLE IF NOT EXISTS audit_log (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id     uuid        NULL,     -- R15 -> BE1 staff_account.id (NULL nếu tác vụ hệ thống)
    approval_id  uuid        NULL REFERENCES approval_request(id) ON DELETE RESTRICT,
    action       text        NOT NULL,
    target_ref   text        NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- Hoàn tiền & Sổ cái & Đối soát (tiếp Nhóm 1)
CREATE TABLE IF NOT EXISTS refund (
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

CREATE TABLE IF NOT EXISTS ledger_entry (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_id        uuid          NULL REFERENCES refund(id) ON DELETE RESTRICT,
    payment_id       uuid          NULL REFERENCES payment(id) ON DELETE RESTRICT,
    idempotency_key  text          NOT NULL UNIQUE,
    amount           numeric(12,0) NOT NULL,
    entry_type       text          NOT NULL,
    posted_at        timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reconciliation_run (
    id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    business_date  date        NOT NULL,
    provider       text        NOT NULL,
    started_at     timestamptz NOT NULL DEFAULT now(),
    status         text        NOT NULL,
    CONSTRAINT chk_recon_run_status CHECK (status IN ('RUNNING', 'COMPLETED', 'FAILED'))
);

CREATE TABLE IF NOT EXISTS reconciliation_item (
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

-- ----------------------------------------------------------------------------
-- Nhóm 3: Máy in và Agent cơ sở (2 bảng)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS site_agent (
    id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    campus_id  uuid        NOT NULL, -- R08 -> BE1 campus.id
    version    text        NOT NULL,
    last_seen  timestamptz NULL,
    online     boolean     NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS printer (
    id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id        uuid    NOT NULL REFERENCES site_agent(id) ON DELETE RESTRICT,
    qr_code         text    NOT NULL UNIQUE,
    status          text    NOT NULL,
    supports_color  boolean NOT NULL DEFAULT false,
    supports_a3     boolean NOT NULL DEFAULT false,
    CONSTRAINT chk_printer_status CHECK (status IN ('READY', 'OFFLINE', 'MAINTENANCE', 'ERROR'))
);

-- ----------------------------------------------------------------------------
-- Nhóm 4: Phiếu hỗ trợ tầng 1-2 (1 bảng)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS support_ticket (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid        NOT NULL, -- R06 -> BE1 app_user.id
    job_id       uuid        NULL,     -- R11 -> BE1 print_job.id
    payment_id   uuid        NULL REFERENCES payment(id) ON DELETE SET NULL,
    assignee_id  uuid        NULL,     -- R17 -> BE1 staff_account.id
    level        integer     NOT NULL DEFAULT 1,
    status       text        NOT NULL DEFAULT 'OPEN',
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_ticket_level CHECK (level IN (1, 2)),
    CONSTRAINT chk_ticket_status CHECK (status IN ('OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED'))
);

-- ----------------------------------------------------------------------------
-- Nhóm 5: Trợ lý AI (5 bảng)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS chat_session (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL, -- R04 -> BE1 app_user.id
    started_at  timestamptz NOT NULL DEFAULT now(),
    ended_at    timestamptz NULL
);

CREATE TABLE IF NOT EXISTS answer (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id  uuid        NOT NULL REFERENCES chat_session(id) ON DELETE CASCADE,
    question    text        NOT NULL,
    response    text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS feedback (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    answer_id   uuid        NOT NULL UNIQUE REFERENCES answer(id) ON DELETE CASCADE,
    helpful     boolean     NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_document (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    title        text        NOT NULL,
    version      text        NOT NULL,
    valid_from   timestamptz NOT NULL,
    valid_to     timestamptz NULL,
    storage_key  text        NOT NULL,
    CONSTRAINT chk_ai_document_valid_range CHECK (valid_to IS NULL OR valid_to > valid_from)
);

CREATE TABLE IF NOT EXISTS answer_source (
    id           uuid  PRIMARY KEY DEFAULT gen_random_uuid(),
    answer_id    uuid  NOT NULL REFERENCES answer(id) ON DELETE CASCADE,
    document_id  uuid  NOT NULL REFERENCES ai_document(id) ON DELETE RESTRICT,
    CONSTRAINT uq_answer_source_pair UNIQUE (answer_id, document_id)
);
