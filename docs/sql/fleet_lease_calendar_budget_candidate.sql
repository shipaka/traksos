-- Candidate only, not a server migration. Coordinate general HTTP budget first.
create table fleet_lease_calendar_budget (
  scope text not null check (scope in ('global','actor')),
  identity_key text collate "C" not null,
  bucket bigint not null check (bucket>0),
  used integer not null check (used between 1 and 10000),
  primary key(scope,identity_key,bucket),
  check ((scope='global' and identity_key='global') or
    (scope='actor' and identity_key ~ '^[0-9a-f]{64}$'))
);
create index fleet_lease_calendar_budget_bucket_idx on fleet_lease_calendar_budget(bucket);
-- Runtime SELECT/INSERT/UPDATE only as required; maintenance deletion separate.
-- No raw account identifiers, tokens, date filters or contract information.
-- Retention, clock rollback and safe pruning require explicit approval.
