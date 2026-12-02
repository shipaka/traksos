-- Y candidate only; not an active migration.
-- Apply only with the approved R/X grant store and independently authorized signer.
create table counterparty_grant_approval_consumptions (
  approval_id uuid primary key,
  deployment text not null check(deployment ~ '^[A-Za-z0-9._:-]{1,120}$'),
  authority_id text not null check(authority_id ~ '^[A-Za-z0-9._:-]{1,120}$'),
  key_fingerprint text not null check(key_fingerprint ~ '^[a-f0-9]{64}$'),
  authority_epoch bigint not null check(authority_epoch>0),
  scope_id uuid not null,
  action text not null check(action in ('issue','revoke')),
  command_digest text not null check(command_digest ~ '^[a-f0-9]{64}$'),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  consumed_at timestamptz not null default clock_timestamp(),
  check(issued_at<=consumed_at and consumed_at<expires_at and expires_at-issued_at<=interval '1 minute')
);
revoke all on counterparty_grant_approval_consumptions from public;
create function counterparty_grant_approval_immutable() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  raise exception 'approval consumption mutation prohibited';
end $$;
create trigger counterparty_grant_approval_no_change
before update or delete or truncate on counterparty_grant_approval_consumptions
for each statement execute function counterparty_grant_approval_immutable();
revoke all on function counterparty_grant_approval_immutable() from public;
-- No raw signature, bearer or invoice values stored. Scope/digest are still
-- sensitive. No production grants here; narrow insert and returning privileges,
-- isolated ownership, retention and backup/restore review are required.
-- Consumption is in the existing grant transaction, never committed separately.
