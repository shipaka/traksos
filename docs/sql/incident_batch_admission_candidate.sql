-- P12-18 X candidate only. Do not copy into active migrations or execute
-- before explicit security review, role provisioning and PG acceptance.
begin;
create table public.incident_batch_admission (
  mode text not null check (mode in ('run','receipt','capability')),
  scope text not null check (scope in ('global','owner','session')),
  scope_key text not null check (scope_key ~ '^[a-f0-9]{64}$'),
  used integer not null check (used between 1 and 10000),
  window_seconds integer not null check (window_seconds between 60 and 3600),
  window_start bigint not null check (window_start >= 0),
  primary key (mode,scope,scope_key),
  check (window_start % window_seconds = 0)
);
revoke all on public.incident_batch_admission from public;
-- A separate reviewed runtime role must receive only the necessary privileges.
-- No generic DELETE/TRUNCATE, no automatic cleanup of global/owner rows.
-- Session-row retention and window-size changes require a reviewed maintenance
-- protocol, with admission stopped and no resetting of live budgets.
commit;
