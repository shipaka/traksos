-- #336: immutable non-overlapping HTTP response buckets, not rolling totals.
-- Bucket index is process monotonic time; stored_at is database receipt time.
CREATE TABLE IF NOT EXISTS technical_http_epoch (
  epoch_id uuid PRIMARY KEY,
  bucket_ms bigint NOT NULL CHECK (bucket_ms BETWEEN 1 AND 9007199254740991),
  duration_bounds jsonb NOT NULL CHECK (jsonb_typeof(duration_bounds) = 'array'
    AND jsonb_array_length(duration_bounds) BETWEEN 1 AND 100)
);
CREATE TABLE IF NOT EXISTS technical_http_bucket (
  epoch_id uuid NOT NULL REFERENCES technical_http_epoch(epoch_id),
  bucket_index bigint NOT NULL CHECK (bucket_index BETWEEN 0 AND 9007199254740991),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  stored_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (epoch_id,bucket_index)
);
CREATE INDEX IF NOT EXISTS technical_http_bucket_retention ON technical_http_bucket(stored_at,epoch_id,bucket_index);
