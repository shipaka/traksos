-- CANDIDATE ONLY: not an active migration.
-- Retention, privacy, permissions, lock ordering and deployment require approval.
CREATE TABLE consult_specialty_quotes (
  id uuid PRIMARY KEY,
  client_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  vehicle_id uuid,
  specialty text NOT NULL CHECK (specialty ~ '^[a-z][a-z0-9_-]{0,63}$'),
  tariff_revision text NOT NULL CHECK (length(btrim(tariff_revision)) BETWEEN 1 AND 128 AND length(tariff_revision)<=128),
  total integer NOT NULL CHECK (total>0),
  issued_ms bigint NOT NULL CHECK (issued_ms BETWEEN 0 AND 9007199254740991),
  expires_ms bigint NOT NULL CHECK (expires_ms BETWEEN 0 AND 9007199254740991),
  order_id uuid UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  consumed_ms bigint,
  CHECK (expires_ms>issued_ms AND expires_ms-issued_ms<=300000),
  CHECK ((order_id IS NULL AND consumed_ms IS NULL) OR
    (order_id IS NOT NULL AND consumed_ms IS NOT NULL AND consumed_ms>=issued_ms AND consumed_ms<expires_ms))
);
CREATE INDEX consult_specialty_quotes_expiry ON consult_specialty_quotes(expires_ms) WHERE order_id IS NULL;
-- Scope UUIDs deliberately do not FK to mutable user/vehicle rows: actual
-- authorization comes from locked canonical records, not quote existence.
-- Define approved retention/deletion policy before applying this candidate.
