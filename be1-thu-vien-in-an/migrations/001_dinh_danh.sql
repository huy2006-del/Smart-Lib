-- 01 Định danh và tổ chức (ERD 3.1)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE campus (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code      varchar(20) NOT NULL UNIQUE,
  name      varchar(200) NOT NULL,
  is_pilot  boolean NOT NULL DEFAULT false
);

CREATE TABLE app_user (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_code    varchar(30) UNIQUE,            -- định danh chính
  google_subject  varchar(64) UNIQUE,
  email           varchar(254) NOT NULL UNIQUE,
  full_name       varchar(200) NOT NULL,
  user_group      varchar(20) NOT NULL DEFAULT 'STUDENT'
                  CHECK (user_group IN ('STUDENT','LECTURER','STAFF')),
  status          varchar(20) NOT NULL DEFAULT 'ACTIVE'
                  CHECK (status IN ('ACTIVE','LOCKED','GRADUATED')),
  home_campus_id  uuid REFERENCES campus(id),
  last_synced_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff_account (
  user_id           uuid PRIMARY KEY REFERENCES app_user(id),
  role              varchar(20) NOT NULL CHECK (role IN ('LIBRARIAN','ADMIN','SUPPORT_L2')),
  mfa_required      boolean NOT NULL DEFAULT false,
  allowed_networks  jsonb NOT NULL DEFAULT '[]'::jsonb   -- danh sách CIDR, rỗng = không giới hạn
);

CREATE TABLE staff_campus_scope (
  user_id    uuid REFERENCES staff_account(user_id) ON DELETE CASCADE,
  campus_id  uuid REFERENCES campus(id),
  PRIMARY KEY (user_id, campus_id)
);

CREATE TABLE card_mapping (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id),
  card_type   varchar(20) NOT NULL CHECK (card_type IN ('MAGNETIC','NFC','BARCODE')),
  card_value  varchar(100) NOT NULL UNIQUE,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX card_mapping_user_idx ON card_mapping(user_id);

CREATE TABLE qr_token (
  nonce       varchar(64) PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES app_user(id),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE INDEX qr_token_expires_idx ON qr_token(expires_at);

CREATE TABLE consent_record (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES app_user(id),
  consent_version  varchar(20) NOT NULL,
  accepted_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, consent_version)
);
