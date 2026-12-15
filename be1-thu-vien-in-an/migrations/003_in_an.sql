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
