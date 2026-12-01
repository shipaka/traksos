-- INACTIVE candidate. No grant issuer or production migration.
-- Accepted windows are immutable; revocation is terminal. Issuance must
-- verify owner authority, employee acceptance and exact booking ownership.
CREATE TABLE sto_employee_time_membership_grants (
  station_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  accepted_at_ms bigint NOT NULL CHECK (accepted_at_ms >= 0),
  from_ms bigint NOT NULL CHECK (from_ms >= 0),
  to_ms bigint NOT NULL CHECK (to_ms <= 8640000000000000),
  revoked_at_ms bigint CHECK (revoked_at_ms >= accepted_at_ms),
  PRIMARY KEY (station_id,employee_id),
  UNIQUE (station_id,employee_id,owner_id),
  CHECK (from_ms < to_ms AND accepted_at_ms < to_ms)
);
CREATE TABLE sto_employee_time_booking_grants (
  station_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  booking_id uuid NOT NULL,
  accepted_at_ms bigint NOT NULL CHECK (accepted_at_ms >= 0),
  from_ms bigint NOT NULL CHECK (from_ms >= 0),
  to_ms bigint NOT NULL CHECK (to_ms <= 8640000000000000),
  revoked_at_ms bigint CHECK (revoked_at_ms >= accepted_at_ms),
  PRIMARY KEY (station_id,employee_id,booking_id),
  FOREIGN KEY (station_id,employee_id,owner_id)
    REFERENCES sto_employee_time_membership_grants(station_id,employee_id,owner_id),
  CHECK (from_ms < to_ms AND accepted_at_ms < to_ms)
);
-- Runtime time-store role: SELECT only on grants; no write privileges.
-- Administrative grant issuer, immutable/revocation constraints and canonical
-- ownership-transfer hook must be reviewed together. Do not copy into migrations.
