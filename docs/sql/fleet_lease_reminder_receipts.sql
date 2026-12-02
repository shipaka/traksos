-- CANDIDATE ONLY. Not in server/migrations; do not activate before acceptance.
-- Receipt identity is shared across retries, consent changes and authority epochs.
-- Unique insert and existing notifications insert MUST share one PG transaction.
create table fleet_lease_reminder_receipts (
  receipt_key text collate "C" primary key
    check (receipt_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default clock_timestamp()
);
-- No contract/user/vehicle IDs or message payload are stored here.
-- Restrict runtime to INSERT and SELECT(receipt_key) needed for RETURNING.
-- No application UPDATE/DELETE/TRUNCATE. Explicit role/retention design pending.
