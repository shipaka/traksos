-- #336: internal technical alert state and durable notice intents.
-- Series IDs identify configured monitored resources, not process runs.
CREATE TABLE IF NOT EXISTS technical_alert_state (
  series_id uuid PRIMARY KEY,
  metric text NOT NULL CHECK (metric IN ('process_rss_bytes', 'process_heap_used_bytes',
    'process_cpu_one_core_percent', 'filesystem_available_bytes', 'postgres_roundtrip_ms')),
  severity text CHECK (severity IN ('warning', 'critical')),
  telemetry text NOT NULL DEFAULT 'initial' CHECK (telemetry IN ('initial', 'available', 'unknown')),
  last_evaluated_at_ms bigint CHECK (last_evaluated_at_ms BETWEEN 0 AND 9007199254740991),
  last_observed_at_ms bigint CHECK (last_observed_at_ms BETWEEN 0 AND last_evaluated_at_ms),
  normal_since_ms bigint CHECK (normal_since_ms BETWEEN 0 AND last_observed_at_ms),
  last_risk_notice_at_ms bigint CHECK (last_risk_notice_at_ms BETWEEN 0 AND last_evaluated_at_ms),
  sequence bigint NOT NULL DEFAULT 0 CHECK (sequence BETWEEN 0 AND 9007199254740991)
);
CREATE TABLE IF NOT EXISTS technical_alert_outbox (
  series_id uuid NOT NULL REFERENCES technical_alert_state(series_id),
  sequence bigint NOT NULL CHECK (sequence BETWEEN 1 AND 9007199254740991),
  kind text NOT NULL CHECK (kind IN ('opened', 'escalated', 'deescalated', 'reminder',
    'recovered', 'telemetry_lost', 'telemetry_restored')),
  severity text CHECK (severity IN ('warning', 'critical')),
  evaluated_at_ms bigint NOT NULL CHECK (evaluated_at_ms BETWEEN 0 AND 9007199254740991),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (series_id, sequence),
  CHECK ((kind = 'recovered' AND severity IS NULL) OR
    (kind IN ('opened', 'escalated', 'deescalated', 'reminder') AND severity IS NOT NULL) OR
    kind IN ('telemetry_lost', 'telemetry_restored'))
);
CREATE INDEX IF NOT EXISTS technical_alert_outbox_order
  ON technical_alert_outbox (created_at, series_id, sequence);
