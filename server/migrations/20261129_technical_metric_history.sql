-- #336: technical readings only, never request payloads, customer identifiers,
-- database connection strings, host paths or raw errors. A run UUID separates restarts.
CREATE TABLE IF NOT EXISTS technical_metric_history (
  run_id uuid NOT NULL,
  metric text NOT NULL CHECK (metric IN (
    'process_rss_bytes', 'process_heap_used_bytes', 'process_cpu_one_core_percent',
    'filesystem_available_bytes', 'postgres_roundtrip_ms'
  )),
  observed_at_ms bigint NOT NULL CHECK (observed_at_ms BETWEEN 0 AND 9007199254740991),
  stored_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN (
    'observed', 'invalid_clock', 'unavailable', 'baseline_required',
    'counter_reset', 'interval_gap', 'busy', 'timeout'
  )),
  value double precision,
  PRIMARY KEY (run_id, metric, observed_at_ms),
  CHECK ((status = 'observed' AND value IS NOT NULL AND value >= 0 AND value < 'Infinity'::double precision)
      OR (status <> 'observed' AND value IS NULL)),
  CHECK (
    status IN ('observed', 'unavailable') OR
    (metric IN ('process_rss_bytes', 'process_heap_used_bytes', 'process_cpu_one_core_percent')
      AND status = 'invalid_clock') OR
    (metric = 'process_cpu_one_core_percent' AND status IN ('baseline_required', 'counter_reset', 'interval_gap')) OR
    (metric IN ('filesystem_available_bytes', 'postgres_roundtrip_ms') AND status IN ('busy', 'timeout'))
  ),
  CHECK (metric NOT IN ('process_rss_bytes', 'process_heap_used_bytes', 'filesystem_available_bytes')
    OR value IS NULL OR (value <= 9007199254740991 AND value = trunc(value)))
);
CREATE INDEX IF NOT EXISTS technical_metric_history_retention
  ON technical_metric_history (stored_at, run_id, metric, observed_at_ms);
