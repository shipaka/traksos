-- P12-07 AE candidate; not an active migration.
-- Retention cleanup and role grants require deployment approval.
create table fleet_lease_reminder_monitor_budget (
  scope_key text not null check (scope_key ~ '^[0-9a-f]{64}$'),
  bucket bigint not null check (bucket>0),
  used integer not null check (used between 1 and 1000),
  primary key(scope_key,bucket)
);
create index fleet_lease_reminder_monitor_budget_bucket
  on fleet_lease_reminder_monitor_budget(bucket);
revoke all on fleet_lease_reminder_monitor_budget from public;
-- Contains only HMAC pseudonyms and aggregate counters, no raw user IDs.
-- Retain active buckets; no truncation/reset during rate-limiting window.
