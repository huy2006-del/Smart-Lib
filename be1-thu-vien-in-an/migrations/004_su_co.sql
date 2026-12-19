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
