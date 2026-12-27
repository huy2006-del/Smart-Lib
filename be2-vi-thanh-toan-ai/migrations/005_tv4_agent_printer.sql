-- ============================================================================
-- Smart-Lib BE 2 — Migration 005 (TV4): site_agent, printer QR SLP1.* & job dispatch
-- Khớp SPEC §2 & §4 M3; đảm bảo idempotent khi chạy lại nhiều lần.
-- ============================================================================

-- 1) Mở rộng bảng site_agent cho đăng ký, xác thực X-Agent-Token & heartbeat
ALTER TABLE site_agent
    ADD COLUMN IF NOT EXISTS name       text        NULL,
    ADD COLUMN IF NOT EXISTS status     text        NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS token_hash text        NULL,
    ADD COLUMN IF NOT EXISTS metadata   jsonb       NULL,
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_site_agent_status'
    ) THEN
        ALTER TABLE site_agent
            ADD CONSTRAINT chk_site_agent_status
            CHECK (status IN ('ACTIVE', 'DISABLED'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_site_agent_campus
    ON site_agent (campus_id);

CREATE INDEX IF NOT EXISTS idx_site_agent_token_hash
    ON site_agent (token_hash) WHERE token_hash IS NOT NULL;

-- 2) Mở rộng bảng printer & ràng buộc định dạng QR SLP1.*
ALTER TABLE printer
    ADD COLUMN IF NOT EXISTS model      text        NULL,
    ADD COLUMN IF NOT EXISTS location   text        NULL,
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_printer_qr_prefix'
    ) THEN
        ALTER TABLE printer
            ADD CONSTRAINT chk_printer_qr_prefix
            CHECK (qr_code ~ '^SLP1\.[A-Za-z0-9][A-Za-z0-9._-]{1,94}$');
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_printer_agent_id
    ON printer (agent_id);

-- 3) Bảng hàng đợi đẩy lệnh in xuống Agent (UC-14, SQ-04)
CREATE TABLE IF NOT EXISTS printer_job_dispatch (
    id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    printer_id      uuid        NOT NULL REFERENCES printer(id) ON DELETE RESTRICT,
    job_id          uuid        NOT NULL,
    job_code        text        NOT NULL,
    download_url    text        NOT NULL,
    sheets          integer     NOT NULL CHECK (sheets >= 0),
    options         jsonb       NOT NULL DEFAULT '{}'::jsonb,
    idempotency_key text        NOT NULL UNIQUE,
    status          text        NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'DELIVERED', 'ACKED', 'FAILED')),
    created_at      timestamptz NOT NULL DEFAULT now(),
    delivered_at    timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_printer_job_dispatch_printer_status
    ON printer_job_dispatch (printer_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_printer_job_dispatch_job_id
    ON printer_job_dispatch (job_id);
