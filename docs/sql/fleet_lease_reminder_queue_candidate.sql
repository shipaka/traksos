-- P12-07 stage AC: REVIEW ONLY. Not an active migration.
-- Queue membership is a hint, NOT authorization or a notification receipt.
create table fleet_lease_reminder_queue (
  business_day date not null,
  grant_revision uuid not null,
  organization_id uuid not null,
  recipient_id uuid not null,
  authority_epoch uuid not null,
  state text not null default 'pending' check (state in ('pending','running','done','exhausted')),
  attempts integer not null default 0 check (attempts between 0 and 128),
  available_at timestamptz not null default clock_timestamp(),
  claim_token uuid,
  lease_until timestamptz,
  primary key (business_day,grant_revision),
  check ((state='running' and claim_token is not null and lease_until is not null)
    or (state<>'running' and claim_token is null and lease_until is null))
);
create index fleet_lease_reminder_queue_pending
  on fleet_lease_reminder_queue(business_day,available_at,grant_revision)
  where state='pending';
create index fleet_lease_reminder_queue_running
  on fleet_lease_reminder_queue(business_day,lease_until,grant_revision)
  where state='running';
revoke all on fleet_lease_reminder_queue from public;
-- No raw contract data, bearer, recipient contact details or messages.
-- Review FK/retention/erasure and service role privileges before activation.
-- Expired past-day rows are not reclaimed. Retention cleanup is separate,
-- must not remove durable notification receipts or resurrect daily jobs.
