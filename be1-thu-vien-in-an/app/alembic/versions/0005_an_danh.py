"""Yêu cầu ẩn danh BE 2 chờ xác nhận."""

from alembic import op

revision = "0005_an_danh"
down_revision = "0004_nguoi2_3_5"


def upgrade() -> None:
    op.execute("""
        CREATE TABLE anonymize_outbox (
            user_id uuid PRIMARY KEY,
            actor_id uuid,
            reason text NOT NULL,
            attempts integer NOT NULL DEFAULT 0,
            next_attempt_at timestamptz NOT NULL DEFAULT now()
        )
    """)


def downgrade() -> None:
    op.drop_table("anonymize_outbox")
