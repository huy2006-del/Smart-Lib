-- 01 Định danh và tổ chức (ERD 3.1)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE campus (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code      varchar(20) NOT NULL UNIQUE,
  name      varchar(200) NOT NULL,
  is_pilot  boolean NOT NULL DEFAULT false,
  -- Dải IP (CIDR) của Wi-Fi/mạng thư viện. Tự mượn bằng app và nhả lệnh in chỉ chấp nhận từ các dải này.
  -- Rỗng = không giới hạn (chỉ dùng khi dev).
  self_service_networks  jsonb NOT NULL DEFAULT '[]'::jsonb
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
                  CHECK (status IN ('ACTIVE','LOCKED','GRADUATED','ANONYMIZED')),
  home_campus_id  uuid REFERENCES campus(id),
  last_synced_at  timestamptz,
  inactive_since  timestamptz,                   -- lúc chuyển sang LOCKED/GRADUATED, để tính thời hạn lưu
  anonymized_at   timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff_account (
  user_id           uuid PRIMARY KEY REFERENCES app_user(id),
  -- ACCOUNTANT: kế toán/tài chính, xem doanh thu, đối soát, xử lý tiền vào không khớp (phần lớn ở BE 2)
  role              varchar(20) NOT NULL CHECK (role IN ('LIBRARIAN','ADMIN','SUPPORT_L2','ACCOUNTANT')),
  mfa_required      boolean NOT NULL DEFAULT true,   -- v1.1: mọi nhân sự bắt buộc 2FA
  allowed_networks  jsonb NOT NULL DEFAULT '[]'::jsonb   -- danh sách CIDR, rỗng = không giới hạn
);

-- Xác thực hai lớp TOTP cho nhân sự. Bí mật mã hóa AES-256-GCM bằng MFA_ENC_KEY.
CREATE TABLE staff_mfa (
  user_id      uuid PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  secret_enc   text NOT NULL,
  enabled_at   timestamptz,                       -- NULL: đã tạo bí mật nhưng chưa xác nhận mã đầu tiên
  last_step    bigint NOT NULL DEFAULT 0,         -- chặn dùng lại cùng một mã
  created_at   timestamptz NOT NULL DEFAULT now()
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
  withdrawn_at     timestamptz,                    -- rút đồng ý
  UNIQUE (user_id, consent_version)
);

-- Yêu cầu của chủ thể dữ liệu (Luật BVDLCN 91/2025): xuất dữ liệu, xóa, rút đồng ý
CREATE TABLE data_request (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app_user(id),
  kind          varchar(20) NOT NULL CHECK (kind IN ('EXPORT','DELETE','WITHDRAW_CONSENT')),
  status        varchar(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','DONE','REJECTED')),
  reason        text,
  note          text,
  processed_by  uuid REFERENCES app_user(id),
  processed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX data_request_pending_idx ON data_request(status) WHERE status = 'PENDING';
