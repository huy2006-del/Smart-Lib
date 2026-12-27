-- ============================================================================
-- Smart-Lib BE 2 — Migration 003 (TV2): Bảng giá (UC-40) & Thanh toán (UC-15)
-- Bổ sung cột vận hành tương thích 100% Migration 001, 002 và scripts/seed.js.
-- ============================================================================

-- 1) price_table: giữ nguyên excl_price_table_no_overlap (EXCLUDE USING gist)
ALTER TABLE price_table
    ADD COLUMN IF NOT EXISTS name        text        NULL,
    ADD COLUMN IF NOT EXISTS description text        NULL,
    ADD COLUMN IF NOT EXISTS created_by  uuid        NULL,
    ADD COLUMN IF NOT EXISTS created_at  timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at  timestamptz NOT NULL DEFAULT now();

-- 2) payment: hỗ trợ MoMo/VietQR, retry thanh toán giữ be1_payment_ref & audit timestamps
ALTER TABLE payment
    ADD COLUMN IF NOT EXISTS be1_payment_ref   text        NULL,
    ADD COLUMN IF NOT EXISTS parent_payment_id uuid        NULL REFERENCES payment(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS pay_url           text        NULL,
    ADD COLUMN IF NOT EXISTS qr_content        text        NULL,
    ADD COLUMN IF NOT EXISTS expires_at        timestamptz NULL,
    ADD COLUMN IF NOT EXISTS description       text        NULL,
    ADD COLUMN IF NOT EXISTS provider_payload  jsonb       NULL,
    ADD COLUMN IF NOT EXISTS paid_at           timestamptz NULL,
    ADD COLUMN IF NOT EXISTS updated_at        timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_payment_provider_ref
    ON payment (provider_ref) WHERE provider_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_be1_ref
    ON payment (be1_payment_ref) WHERE be1_payment_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_job_created
    ON payment (job_id, created_at DESC) WHERE job_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_fine_created
    ON payment (fine_id, created_at DESC) WHERE fine_id IS NOT NULL;
