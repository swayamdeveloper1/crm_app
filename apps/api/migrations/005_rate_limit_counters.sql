-- One-row upsert is atomic across API processes and Worker isolates.
CREATE TABLE rate_limit_counters (
  bucket_key TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL CHECK (request_count >= 0),
  reset_at TIMESTAMPTZ NOT NULL
);
