"""Phiên nhân sự, đồng bộ, nhật ký và chống gửi trùng."""

from alembic import op

revision = "0003_nguoi1"
down_revision = "0002_hoan_tien_tu_web"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE idempotency_record ADD COLUMN request_hash varchar(64);
        CREATE TABLE audit_outbox (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            payload jsonb NOT NULL,
            attempts integer NOT NULL DEFAULT 0,
            status varchar(10) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','FAILED')),
            next_attempt_at timestamptz NOT NULL DEFAULT now(),
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX audit_pending_idx ON audit_outbox(next_attempt_at) WHERE status='PENDING';
        ALTER TABLE app_user ADD COLUMN sync_attempted_at timestamptz;
        ALTER TABLE app_user ADD COLUMN manually_locked boolean NOT NULL DEFAULT false;
        UPDATE app_user SET manually_locked=true WHERE status='LOCKED';
        ALTER TABLE app_user ADD COLUMN token_version integer NOT NULL DEFAULT 0;
        ALTER TABLE staff_mfa ADD COLUMN failed_attempts integer NOT NULL DEFAULT 0,
            ADD COLUMN locked_until timestamptz;
    """)


def downgrade() -> None:
    op.execute("""
        ALTER TABLE idempotency_record DROP COLUMN request_hash;
        DROP TABLE audit_outbox;
        ALTER TABLE staff_mfa DROP COLUMN locked_until, DROP COLUMN failed_attempts;
        ALTER TABLE app_user DROP COLUMN token_version, DROP COLUMN manually_locked, DROP COLUMN sync_attempted_at;
    """)
