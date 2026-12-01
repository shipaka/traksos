-- Candidate only: not in server/migrations. Requires approved legal authority,
-- retention, privileges and coordinated global lock order.
-- Metadata binding only; no copy of contract, document or bearer token.
create table fleet_lease_contract_intents (
  intent_id uuid primary key,
  actor_id uuid not null,
  request_id uuid not null,
  session_binding text not null check (session_binding ~ '^[0-9a-f]{64}$'),
  approval_id text not null check (approval_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  expected_revision integer not null check (expected_revision between 0 and 2147483646),
  row_digest text not null check (row_digest ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  unique(actor_id,request_id),
  check (expires_at = issued_at + interval '15 minutes')
);
revoke all on fleet_lease_contract_intents from public;
create function fleet_lease_contract_intent_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'lease intent binding is immutable';
end;
$$;
create trigger fleet_lease_contract_intent_immutable
before update or delete on fleet_lease_contract_intents
for each row execute function fleet_lease_contract_intent_immutable();
-- Expired bindings stay reserved; no automatic deletion/reissue. DBA/TRUNCATE,
-- lawful erasure, retention and key tombstones require explicit review.
