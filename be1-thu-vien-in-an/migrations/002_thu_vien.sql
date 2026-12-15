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
