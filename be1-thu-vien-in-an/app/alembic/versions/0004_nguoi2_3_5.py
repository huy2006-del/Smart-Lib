"""Mở rộng tìm không dấu (unaccent), ẩn danh hóa (fine, data_request, incident_usage), bảng device_token."""

from alembic import op

revision = "0004_nguoi2_3_5"
down_revision = "0003_nguoi1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE EXTENSION IF NOT EXISTS unaccent;
        ALTER TABLE fine ALTER COLUMN user_id DROP NOT NULL;
        ALTER TABLE data_request ALTER COLUMN user_id DROP NOT NULL;

        ALTER TABLE incident_usage DROP CONSTRAINT incident_usage_pkey;
        ALTER TABLE incident_usage ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
        ALTER TABLE incident_usage ADD PRIMARY KEY (id);
        ALTER TABLE incident_usage ALTER COLUMN user_id DROP NOT NULL;
        CREATE UNIQUE INDEX incident_usage_incident_user_uniq
            ON incident_usage(incident_id, user_id) WHERE user_id IS NOT NULL;

        CREATE TABLE device_token (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES app_user(id),
            platform varchar(10) NOT NULL CHECK (platform IN ('FCM','APNS')),
            token varchar(512) NOT NULL UNIQUE,
            active boolean NOT NULL DEFAULT true,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX ix_device_token_user_id ON device_token(user_id);
    """)


def downgrade() -> None:
    op.execute("""
        DROP TABLE IF EXISTS device_token;
        DROP INDEX IF EXISTS incident_usage_incident_user_uniq;
        DELETE FROM incident_usage WHERE user_id IS NULL;
        ALTER TABLE incident_usage DROP CONSTRAINT incident_usage_pkey;
        ALTER TABLE incident_usage DROP COLUMN id;
        ALTER TABLE incident_usage ALTER COLUMN user_id SET NOT NULL;
        ALTER TABLE incident_usage ADD PRIMARY KEY (incident_id, user_id);
        DELETE FROM data_request WHERE user_id IS NULL;
        ALTER TABLE data_request ALTER COLUMN user_id SET NOT NULL;
        DELETE FROM fine WHERE user_id IS NULL;
        ALTER TABLE fine ALTER COLUMN user_id SET NOT NULL;
    """)
