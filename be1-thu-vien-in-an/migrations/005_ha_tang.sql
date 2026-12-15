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
