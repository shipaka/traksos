-- CANDIDATE ONLY: apply after the ECU index and review candidate schemas.
-- No global user roles or authentication changes.
create table techbase_ecu_qualification_events (
  reviewer_id uuid not null references users(id),
  revision integer not null check(revision>0),
  event_id uuid not null unique,
  action text not null check(action in ('grant','revoke')),
  evidence_id text,
  valid_until timestamptz,
  actor_id uuid not null references users(id),
  reason text not null check(length(reason) between 10 and 500),
  created_at timestamptz not null default now(),
  primary key(reviewer_id,revision),
  check((action='grant' and evidence_id is not null and length(evidence_id) between 1 and 120 and valid_until is not null) or
        (action='revoke' and evidence_id is null and valid_until is null))
);
-- A qualification evidence decision is single use across accounts.
create unique index techbase_ecu_qualification_evidence_once on techbase_ecu_qualification_events(evidence_id)
  where action='grant';
-- Immutable ledger: no UPDATE/DELETE in service. Privilege policy required.
-- All writes serialize on techbase_ecu_index_state FOR UPDATE.
