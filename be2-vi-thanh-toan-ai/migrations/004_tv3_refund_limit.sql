-- ============================================================================
-- Smart-Lib BE 2 — Migration 004: TV3 Hoàn tiền (UC-33), refund_limit & chống trùng
-- Phụ thuộc: 001_init_be2_pilot.sql, 002_tv1_compat_and_guards.sql, 003_tv2_pricing_payment.sql
-- ============================================================================

-- 1) Mở rộng bảng refund:
--    - Cho phép payment_id NULL & amount >= 0 (hỗ trợ lệnh in 100% free_sheets)
--    - Bổ sung 'CANCELLED' vào chk_refund_status để đồng bộ approval_request
--    - Bổ sung metadata liên kết BE 1, cổng thanh toán & idempotency
ALTER TABLE refund
    ALTER COLUMN payment_id DROP NOT NULL;

ALTER TABLE refund
    DROP CONSTRAINT IF EXISTS chk_refund_amount;

ALTER TABLE refund
    ADD CONSTRAINT chk_refund_amount CHECK (amount >= 0);

ALTER TABLE refund
    DROP CONSTRAINT IF EXISTS chk_refund_status;

ALTER TABLE refund
    ADD CONSTRAINT chk_refund_status
    CHECK (status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'COMPLETED', 'FAILED'));

ALTER TABLE refund
    ADD COLUMN IF NOT EXISTS job_id              uuid        NULL,
    ADD COLUMN IF NOT EXISTS fine_id             uuid        NULL,
    ADD COLUMN IF NOT EXISTS requested_by        uuid        NULL,
    ADD COLUMN IF NOT EXISTS approved_by         uuid        NULL,
    ADD COLUMN IF NOT EXISTS idempotency_key     text        NULL,
    ADD COLUMN IF NOT EXISTS provider_refund_ref text        NULL,
    ADD COLUMN IF NOT EXISTS be1_refund_id       uuid        NULL,
    ADD COLUMN IF NOT EXISTS free_sheets         integer     NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS updated_at          timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_refund_free_sheets'
    ) THEN
        ALTER TABLE refund
            ADD CONSTRAINT chk_refund_free_sheets CHECK (free_sheets >= 0);
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_refund_idempotency_key
    ON refund (idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Chống hoàn tiền trùng hoặc song song trên cùng job_id ở BE 2 (bao gồm cả PENDING)
CREATE UNIQUE INDEX IF NOT EXISTS uq_refund_job_active
    ON refund (job_id)
    WHERE job_id IS NOT NULL AND status IN ('AUTO_APPROVED', 'PENDING', 'APPROVED', 'COMPLETED');

CREATE INDEX IF NOT EXISTS idx_refund_requested_created
    ON refund (requested_by, created_at DESC)
    WHERE requested_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_refund_payment_id
    ON refund (payment_id)
    WHERE payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_refund_status_created
    ON refund (status, created_at DESC);

-- 2) Mở rộng bảng refund_limit cho quản trị hạn mức theo nhân sự
ALTER TABLE refund_limit
    ADD COLUMN IF NOT EXISTS valid_to    timestamptz NULL,
    ADD COLUMN IF NOT EXISTS updated_by  uuid        NULL,
    ADD COLUMN IF NOT EXISTS created_at  timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at  timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_refund_limit_valid_range'
    ) THEN
        ALTER TABLE refund_limit
            ADD CONSTRAINT chk_refund_limit_valid_range
            CHECK (valid_to IS NULL OR valid_to > valid_from);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_refund_limit_staff_valid
    ON refund_limit (staff_id, valid_from DESC);
