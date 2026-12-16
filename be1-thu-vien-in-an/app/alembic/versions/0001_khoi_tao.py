"""Khởi tạo bảng theo ERD 3.1 – 3.3 (chuyển nguyên từ 5 file SQL của bản NestJS).

Giữ SQL thuần cho các thứ SQLModel không khai báo được: CHECK, index một phần, cột tsvector tự sinh,
ràng buộc loại trừ chính sách mượn chồng ngày. Bảng mới về sau dùng `alembic revision --autogenerate`.

Revision ID: 0001_khoi_tao
Revises:
Create Date: 2026-12-16
"""
from alembic import op

revision = "0001_khoi_tao"
down_revision = None
branch_labels = None
depends_on = None

SQL = r"""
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

-- 02 Thư viện (ERD 3.2)
CREATE TABLE title (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  isbn           varchar(20),
  name           varchar(500) NOT NULL,
  authors        text,
  publisher      varchar(300),
  pub_year       int,
  subject        varchar(200),
  material_type  varchar(20) NOT NULL DEFAULT 'BOOK' CHECK (material_type IN ('BOOK','THESIS','RARE')),
  search_vector  tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(authors,'') || ' ' || coalesce(isbn,'') || ' ' || coalesce(subject,''))
  ) STORED,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX title_search_idx ON title USING gin(search_vector);
CREATE INDEX title_isbn_idx ON title(isbn);

CREATE TABLE copy (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id            uuid NOT NULL REFERENCES title(id),
  barcode             varchar(50) NOT NULL UNIQUE,      -- khớp 1-1 với bản sách
  campus_id           uuid NOT NULL REFERENCES campus(id),
  shelf_code          varchar(30),
  -- ON_HOLD: đang giữ cho một lượt đặt trước đã READY
  status              varchar(20) NOT NULL DEFAULT 'AVAILABLE'
                      CHECK (status IN ('AVAILABLE','ON_LOAN','ON_HOLD','LOST')),
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX copy_title_campus_idx ON copy(title_id, campus_id);

CREATE TABLE loan_policy (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_group     varchar(20) NOT NULL,
  material_type  varchar(20) NOT NULL,
  max_items      int NOT NULL,         -- 0 = chỉ đọc tại chỗ
  loan_days      int NOT NULL,
  max_renewals   int NOT NULL,
  renew_days     int NOT NULL,
  fine_per_day   numeric(12,0) NOT NULL,
  effective_from date NOT NULL,
  effective_to   date
);
-- Không chồng ngày hiệu lực cho cùng (nhóm, loại tài liệu)
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE loan_policy ADD CONSTRAINT loan_policy_no_overlap EXCLUDE USING gist (
  user_group WITH =, material_type WITH =,
  daterange(effective_from, coalesce(effective_to, 'infinity'::date), '[]') WITH &&
);

CREATE TABLE loan (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  copy_id           uuid NOT NULL REFERENCES copy(id),
  user_id           uuid REFERENCES app_user(id),    -- NULL sau thời hạn lưu lịch sử mượn (ẩn danh hóa)
  user_group        varchar(20),                     -- giữ lại nhóm để thống kê sau khi ẩn danh
  external_ref      varchar(100),                    -- mã giao dịch bên phần mềm thư viện (khi tích hợp)
  policy_id         uuid NOT NULL REFERENCES loan_policy(id),
  borrow_campus_id  uuid NOT NULL REFERENCES campus(id),
  return_campus_id  uuid REFERENCES campus(id),
  borrowed_at       timestamptz NOT NULL DEFAULT now(),
  due_date          date NOT NULL,
  returned_at       timestamptz,
  renew_count       int NOT NULL DEFAULT 0,
  channel           varchar(20) NOT NULL CHECK (channel IN ('APP_SELF','COUNTER','COUNTER_OFFLINE')),
  client_txn_id     varchar(64) UNIQUE,      -- chống trùng khi đồng bộ
  handled_by        uuid REFERENCES app_user(id)
);
-- Mỗi bản sách chỉ có một loan đang mở
CREATE UNIQUE INDEX loan_one_open_per_copy ON loan(copy_id) WHERE returned_at IS NULL;
CREATE INDEX loan_user_open_idx ON loan(user_id) WHERE returned_at IS NULL;
CREATE INDEX loan_due_idx ON loan(due_date) WHERE returned_at IS NULL;

CREATE TABLE reservation (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_id          uuid NOT NULL REFERENCES title(id),
  user_id           uuid NOT NULL REFERENCES app_user(id),
  pickup_campus_id  uuid NOT NULL REFERENCES campus(id),
  status            varchar(20) NOT NULL DEFAULT 'WAITING'
                    CHECK (status IN ('WAITING','READY','FULFILLED','EXPIRED','CANCELLED')),
  copy_id           uuid REFERENCES copy(id),       -- bản sách đang giữ khi READY
  hold_until        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX reservation_one_active ON reservation(title_id, user_id) WHERE status IN ('WAITING','READY');

CREATE TABLE fine (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id      uuid REFERENCES loan(id),
  user_id      uuid NOT NULL REFERENCES app_user(id),
  -- ILS_BALANCE: số dư phí lấy từ phần mềm thư viện khi tích hợp SIP2/API
  fine_type    varchar(20) NOT NULL CHECK (fine_type IN ('OVERDUE','LOST','DAMAGED','ILS_BALANCE')),
  amount       numeric(12,0) NOT NULL CHECK (amount >= 0),
  status       varchar(20) NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID','PAID','WAIVED')),
  payment_ref  varchar(100),              -- mã giao dịch BE 2
  -- Ghi nhận đã thu sang phần mềm thư viện (SIP2 Fee Paid): NONE khi không tích hợp
  ils_sync     varchar(10) NOT NULL DEFAULT 'NONE' CHECK (ils_sync IN ('NONE','PENDING','DONE')),
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fine_one_overdue_per_loan ON fine(loan_id) WHERE fine_type = 'OVERDUE';
CREATE INDEX fine_user_idx ON fine(user_id, status);
CREATE UNIQUE INDEX fine_one_ils_balance ON fine(user_id) WHERE fine_type = 'ILS_BALANCE' AND status = 'UNPAID';

CREATE TABLE notification_log (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id  uuid NOT NULL REFERENCES app_user(id),
  kind     varchar(30) NOT NULL,   -- DUE_3D, DUE_1D, OVERDUE, RESERVED_READY, PRINT_EXPIRED...
  ref_id   varchar(100) NOT NULL,
  sent_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, ref_id)
);

-- Giao dịch quầy đồng bộ offline bị xung đột, chờ thủ thư xử lý tay (SQ-09)
CREATE TABLE offline_conflict (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_txn_id  varchar(64) NOT NULL UNIQUE,
  campus_id      uuid NOT NULL REFERENCES campus(id),
  payload        jsonb NOT NULL,
  reason         varchar(100) NOT NULL,
  submitted_by   uuid REFERENCES app_user(id),
  resolved_at    timestamptz,
  resolved_by    uuid REFERENCES app_user(id),
  resolution     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Nhật ký giao dịch quầy offline đã xử lý (chống trùng theo client_txn_id cho cả mượn và trả)
CREATE TABLE offline_txn (
  client_txn_id  varchar(64) PRIMARY KEY,
  campus_id      uuid NOT NULL REFERENCES campus(id),
  txn_type       varchar(10) NOT NULL CHECK (txn_type IN ('BORROW','RETURN')),
  result         varchar(20) NOT NULL CHECK (result IN ('APPLIED','CONFLICT')),
  detail         jsonb,
  processed_at   timestamptz NOT NULL DEFAULT now()
);

-- 03 In ấn (ERD 3.3)
-- v1.1: agent tại cơ sở, danh mục máy in và adapter theo hãng thuộc BE 2.
-- BE 1 chỉ lưu mã máy in (printer_id) do BE 2 cấp, không có khóa ngoại.

CREATE TABLE print_file (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid REFERENCES app_user(id),     -- NULL sau thời hạn lưu
  storage_key      varchar(300) NOT NULL,            -- file gốc, mã hóa phía server
  pdf_storage_key  varchar(300),                     -- bản PDF sau chuyển đổi
  original_name    varchar(300) NOT NULL,
  content_type     varchar(100) NOT NULL,
  size_bytes       bigint NOT NULL,
  source           varchar(20) NOT NULL DEFAULT 'UPLOAD' CHECK (source IN ('UPLOAD','CAMERA','GOOGLE_DRIVE')),
  status           varchar(20) NOT NULL DEFAULT 'UPLOADING'
                   CHECK (status IN ('UPLOADING','PROCESSING','READY','REJECTED','DELETED')),
  page_count       int,
  scan_status      varchar(20) NOT NULL DEFAULT 'PENDING' CHECK (scan_status IN ('PENDING','CLEAN','INFECTED','SKIPPED')),
  reject_reason    varchar(200),
  delete_after     timestamptz NOT NULL,
  deleted_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX print_file_owner_idx ON print_file(owner_id);
CREATE INDEX print_file_processing_idx ON print_file(status) WHERE status = 'PROCESSING';
CREATE INDEX print_file_delete_idx ON print_file(delete_after) WHERE deleted_at IS NULL;

-- Báo giá đã chốt (giá chốt tại thời điểm gửi lệnh, mục 5.2 BRD)
CREATE TABLE print_quote (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid REFERENCES app_user(id),
  file_id            uuid NOT NULL REFERENCES print_file(id),
  campus_id          uuid NOT NULL REFERENCES campus(id),
  copies             int NOT NULL,
  paper_size         varchar(5) NOT NULL,
  color              varchar(10) NOT NULL,
  duplex             boolean NOT NULL,
  page_range         varchar(100),
  pages_selected     int NOT NULL,
  sheets_planned     int NOT NULL,
  free_sheets        int NOT NULL,
  paid_sheets        int NOT NULL,
  unit_price         numeric(12,0) NOT NULL,
  total              numeric(12,0) NOT NULL,
  price_snapshot_id  varchar(100),       -- ở BE 2
  incident_id        uuid,               -- báo giá trong chế độ sự cố (miễn phí)
  original_value     numeric(12,0),      -- giá gốc (để báo cáo thất thu khi sự cố)
  expires_at         timestamptz NOT NULL,
  used_at            timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE print_job (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code               varchar(12) NOT NULL UNIQUE,     -- mã ngắn hiển thị, vd P-24A81
  user_id            uuid REFERENCES app_user(id),  -- NULL sau thời hạn lưu (ẩn danh hóa)
  file_id            uuid NOT NULL REFERENCES print_file(id),
  quote_id           uuid NOT NULL UNIQUE REFERENCES print_quote(id),
  campus_id          uuid NOT NULL REFERENCES campus(id),
  printer_id         varchar(64),                   -- mã máy in ở BE 2 (máy sinh viên quét QR)
  printer_name       varchar(100),
  copies             int NOT NULL CHECK (copies BETWEEN 1 AND 100),
  paper_size         varchar(5) NOT NULL CHECK (paper_size IN ('A4','A3')),
  color              varchar(10) NOT NULL CHECK (color IN ('BW','COLOR')),
  duplex             boolean NOT NULL,
  page_range         varchar(100),
  sheets_planned     int NOT NULL,
  sheets_printed     int NOT NULL DEFAULT 0,
  free_sheets_held   int NOT NULL DEFAULT 0,
  free_sheets_used   int NOT NULL DEFAULT 0,
  unit_price         numeric(12,0) NOT NULL,
  amount_held        numeric(12,0) NOT NULL DEFAULT 0,
  amount_captured    numeric(12,0) NOT NULL DEFAULT 0,
  price_snapshot_id  varchar(100),
  -- PER_JOB: trả tiền từng lệnh qua MoMo/QR (mặc định v1.1). WALLET: ví nội bộ giữ/trừ (khi có giấy phép)
  payment_mode       varchar(10) NOT NULL DEFAULT 'PER_JOB' CHECK (payment_mode IN ('PER_JOB','WALLET')),
  hold_ref           varchar(100),      -- WALLET: mã giữ tiền ở BE 2
  payment_ref        varchar(100),      -- PER_JOB: mã thanh toán ở BE 2
  amount_paid        numeric(12,0) NOT NULL DEFAULT 0,
  amount_refunded    numeric(12,0) NOT NULL DEFAULT 0,   -- hoàn tự động (in thiếu, hủy sau khi trả)
  quota_month        char(7),           -- YYYY-MM giờ VN của tờ miễn phí đã giữ
  -- AWAITING_PAYMENT: chờ trả tiền lệnh (PER_JOB). PENDING_HOLD: đang gọi BE 2 giữ tiền (WALLET).
  -- HELD: đã trả/giữ tiền, chờ nhả tại máy. RELEASED/PRINTING: đang in.
  status             varchar(20) NOT NULL
                     CHECK (status IN ('AWAITING_PAYMENT','PENDING_HOLD','HELD','RELEASED','PRINTING','COMPLETED','PARTIAL',
                                       'EXPIRED','CANCELLED','HOLD_FAILED')),
  status_reason      varchar(200),
  incident_mode      boolean NOT NULL DEFAULT false,
  incident_id        uuid,
  expires_at         timestamptz,
  released_at        timestamptz,
  finished_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX print_job_user_idx ON print_job(user_id, created_at DESC);
CREATE INDEX print_job_held_idx ON print_job(campus_id, status) WHERE status = 'HELD';
CREATE INDEX print_job_expiry_idx ON print_job(expires_at) WHERE status IN ('HELD','AWAITING_PAYMENT');

CREATE TABLE print_event (
  event_id     varchar(100) PRIMARY KEY,     -- agent (BE 2) sinh, chống trùng
  job_id       uuid NOT NULL REFERENCES print_job(id),
  printer_id   varchar(64),                  -- máy báo sự kiện, đối chiếu khi hoàn tiền
  event_type   varchar(20) NOT NULL CHECK (event_type IN ('RELEASED','PROGRESS','JAM','OUT_OF_TONER','ERROR','DONE')),
  sheets       int NOT NULL DEFAULT 0,
  detail       text,
  occurred_at  timestamptz NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX print_event_job_idx ON print_event(job_id, occurred_at);

CREATE TABLE free_quota (
  user_id     uuid REFERENCES app_user(id),
  year_month  char(7),                         -- YYYY-MM giờ VN
  granted     int NOT NULL,
  used        int NOT NULL DEFAULT 0,
  held        int NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, year_month),
  CHECK (used >= 0 AND held >= 0 AND used + held <= granted)
);

-- Gọi tiền sang BE 2 tách khỏi transaction DB: trạng thái lệnh đổi trước, sau đó trừ/nhả tiền,
-- lỗi thì job thử lại (idempotent theo job_id) cho đến khi DONE.
ALTER TABLE print_job ADD COLUMN settlement varchar(10) NOT NULL DEFAULT 'NONE'
  CHECK (settlement IN ('NONE','PENDING','DONE'));
ALTER TABLE print_job ADD COLUMN settlement_attempts int NOT NULL DEFAULT 0;
ALTER TABLE print_job ADD COLUMN free_refunded boolean NOT NULL DEFAULT false;
CREATE INDEX print_job_settlement_idx ON print_job(settlement) WHERE settlement = 'PENDING';

-- Hoàn tiền in lỗi (SQ-07). Mỗi lệnh hoàn một lần, tối đa bằng số tiền đã trừ của lệnh đó.
-- BE 1 kiểm tra quy tắc và ghi nhận; BE 2 chuyển tiền thật (về MoMo/ngân hàng hoặc ví).
CREATE TABLE print_refund (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id          uuid NOT NULL UNIQUE REFERENCES print_job(id),
  user_id         uuid REFERENCES app_user(id),
  amount          numeric(12,0) NOT NULL CHECK (amount >= 0),
  free_sheets     int NOT NULL DEFAULT 0,
  reason          text NOT NULL,
  has_error_log   boolean NOT NULL,         -- có sự kiện lỗi từ agent (JAM/ERROR/OUT_OF_TONER) hay lệnh in thiếu
  requested_by    uuid NOT NULL REFERENCES app_user(id),
  approved_by     uuid REFERENCES app_user(id),  -- quản trị duyệt khi vượt hạn mức hoặc không có log lỗi
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX print_refund_user_idx ON print_refund(user_id, created_at);

-- 04 Chế độ sự cố rút gọn cho pilot (ERD 3.3, phần incident)
-- Pilot: quản trị bật/tắt từ web khi cổng thanh toán hoặc BE 2 lỗi, server trung tâm vẫn chạy.
-- Bản 1.5: công tắc cục bộ tại agent (source = LOCAL_CODE) và in khi server sập, do BE 2 làm phía agent.
CREATE TABLE incident_mode (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope                 varchar(10) NOT NULL CHECK (scope IN ('ALL','CAMPUS')),
  campus_id             uuid REFERENCES campus(id),
  source                varchar(20) NOT NULL CHECK (source IN ('WEB','LOCAL_CODE')),
  external_ref          varchar(100) UNIQUE,      -- bản 1.5: mã agent tự sinh khi bật cục bộ
  activated_by          uuid REFERENCES app_user(id),
  reason                text NOT NULL,
  per_user_sheet_limit  int NOT NULL,
  started_at            timestamptz NOT NULL,
  auto_end_at           timestamptz NOT NULL,
  ended_at              timestamptz,
  ended_by              uuid REFERENCES app_user(id),
  CHECK (scope = 'ALL' OR campus_id IS NOT NULL)
);
CREATE INDEX incident_active_idx ON incident_mode(campus_id) WHERE ended_at IS NULL;

CREATE TABLE incident_usage (
  incident_id     uuid REFERENCES incident_mode(id),
  user_id         uuid REFERENCES app_user(id),
  sheets_used     int NOT NULL DEFAULT 0,
  original_value  numeric(12,0) NOT NULL DEFAULT 0,  -- giá gốc để báo cáo thất thu
  PRIMARY KEY (incident_id, user_id)
);

-- Từng lần in miễn phí do sự cố (INCIDENT_FREE), chống trùng theo event_id khi agent đồng bộ
CREATE TABLE incident_print (
  event_id        varchar(100) PRIMARY KEY,
  incident_id     uuid NOT NULL REFERENCES incident_mode(id),
  user_id         uuid REFERENCES app_user(id),
  print_job_id    uuid REFERENCES print_job(id),
  sheets          int NOT NULL,
  original_value  numeric(12,0) NOT NULL DEFAULT 0,
  occurred_at     timestamptz NOT NULL
);

-- Hạ tầng dùng chung: chống gửi trùng (Idempotency-Key)
CREATE TABLE idempotency_record (
  user_id          varchar(64) NOT NULL,
  idem_key         varchar(100) NOT NULL,
  route            varchar(200) NOT NULL,
  status           varchar(20) NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS','DONE')),
  response_status  int,
  response_body    jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idem_key)
);
CREATE INDEX idempotency_created_idx ON idempotency_record(created_at);

"""

BANG = ['idempotency_record', 'incident_print', 'incident_usage', 'incident_mode', 'print_refund', 'free_quota', 'print_event', 'print_job', 'print_quote', 'print_file', 'offline_txn', 'offline_conflict', 'notification_log', 'fine', 'reservation', 'loan', 'loan_policy', 'copy', 'title', 'data_request', 'consent_record', 'qr_token', 'card_mapping', 'staff_campus_scope', 'staff_mfa', 'staff_account', 'app_user', 'campus']


def upgrade():
    op.execute(SQL)


def downgrade():
    for t in BANG:
        op.execute(f"DROP TABLE IF EXISTS {t} CASCADE")
