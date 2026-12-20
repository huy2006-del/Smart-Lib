"""Phiên nhân sự, đồng bộ, nhật ký và chống gửi trùng."""

from alembic import op

revision = "0003_nguoi1"
down_revision = "0002_hoan_tien_tu_web"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE app_user ADD COLUMN manually_locked boolean NOT NULL DEFAULT false;
        UPDATE app_user SET manually_locked=true WHERE status='LOCKED';
        ALTER TABLE app_user ADD COLUMN token_version integer NOT NULL DEFAULT 0;
        ALTER TABLE staff_mfa ADD COLUMN failed_attempts integer NOT NULL DEFAULT 0,
            ADD COLUMN locked_until timestamptz;
    """)


def downgrade() -> None:
    op.execute("""
        ALTER TABLE staff_mfa DROP COLUMN locked_until, DROP COLUMN failed_attempts;
        ALTER TABLE app_user DROP COLUMN token_version, DROP COLUMN manually_locked;
    """)
