-- CANDIDATE ONLY. Not an active migration.
-- Apply only with approved canonical dispatch composition/retention.
-- One row owns both dedup keys; no duplicate notification or order ledger.
create table next_work_advisory_reservations (
  performer_id uuid not null,
  completed_order_id uuid not null,
  dispatch_id uuid not null,
  suggested_order_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (performer_id, completed_order_id),
  unique (performer_id, dispatch_id),
  check (completed_order_id <> suggested_order_id)
);
-- Deliberately independent of inbox row lifecycle. Retention and deletion
-- policy must be approved before installing; no automatic purge here.
