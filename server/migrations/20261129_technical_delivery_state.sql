-- #336: one conservative delivery attempt per configured channel and notice.
-- Accepted means provider acceptance, not proof that a human received/read it.
CREATE TABLE IF NOT EXISTS technical_alert_delivery (
  channel_id uuid NOT NULL,
  series_id uuid NOT NULL,
  sequence bigint NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','accepted','rejected','unknown')),
  attempt_token uuid UNIQUE,
  lease_until timestamptz,
  finished_at timestamptz,
  PRIMARY KEY (channel_id, series_id, sequence),
  FOREIGN KEY (series_id, sequence) REFERENCES technical_alert_outbox(series_id, sequence),
  CHECK ((status = 'pending' AND attempt_token IS NULL AND lease_until IS NULL AND finished_at IS NULL)
    OR (status = 'sending' AND attempt_token IS NOT NULL AND lease_until IS NOT NULL AND finished_at IS NULL)
    OR (status IN ('accepted','rejected','unknown') AND attempt_token IS NOT NULL AND lease_until IS NULL AND finished_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS technical_alert_delivery_pending
  ON technical_alert_delivery (channel_id, series_id, sequence) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS technical_alert_delivery_expiry
  ON technical_alert_delivery (lease_until, channel_id, series_id, sequence) WHERE status = 'sending';
