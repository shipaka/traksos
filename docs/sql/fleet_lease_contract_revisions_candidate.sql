-- CANDIDATE ONLY. Not in server/migrations. Requires policy, schema and privilege review.
-- One canonical contract revision stream, no copy of documents or party contact data.
-- Text keys are opaque references to the future canonical org/party/evidence providers.
create table fleet_lease_contract_revisions (
  organization_id text not null check (organization_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  authority_epoch text not null check (authority_epoch ~ '^[A-Za-z0-9_-]{1,128}$'),
  contract_id text not null check (contract_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  revision integer not null check (revision > 0),
  vehicle_id uuid not null,
  vehicle_epoch text not null check (vehicle_epoch ~ '^[A-Za-z0-9_-]{1,128}$'),
  kind text not null check (kind in ('rental','leasing')),
  state text not null check (state in ('confirmed','unconfirmed','ended')),
  start_on date,
  end_on date,
  asset_owner_party_id text not null check (asset_owner_party_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  fleet_party_id text not null check (fleet_party_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  document_revision_id text check (document_revision_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  maintenance text not null check (maintenance in ('asset_owner','fleet','shared','unknown')),
  repair text not null check (repair in ('asset_owner','fleet','shared','unknown')),
  request_id uuid not null,
  actor_id uuid not null,
  unique (organization_id, authority_epoch, request_id),
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (organization_id, authority_epoch, contract_id, revision),
  check (asset_owner_party_id <> fleet_party_id),
  check (start_on is null or start_on between date '0001-01-01' and date '9999-12-31'),
  check (end_on is null or end_on between date '0001-01-01' and date '9999-12-31'),
  check (start_on is null or end_on is null or start_on <= end_on),
  check (state = 'unconfirmed' or (start_on is not null and document_revision_id is not null)),
  check (state <> 'ended' or end_on is not null),
  check (state <> 'unconfirmed' or (maintenance = 'unknown' and repair = 'unknown'))
);
-- No grant to application role until independent authorization and approved writer exist.
revoke all on fleet_lease_contract_revisions from public;

-- Draft protection against ordinary mutation. Privileged DBA/owner, TRUNCATE,
-- retention/erasure and disaster recovery require separately reviewed procedures.
create function fleet_lease_contract_revision_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'lease contract revision is immutable';
end;
$$;
create trigger fleet_lease_contract_revision_immutable
before update or delete on fleet_lease_contract_revisions
for each row execute function fleet_lease_contract_revision_immutable();

-- Do not populate this table from HTTP, infer foreign keys or create an epoch by
-- guessing organization from a legacy owner_id. A locked writer, contiguous
-- history/immutable identity validation, approved party mapping, contract
-- lifecycle, source-version advancement and document evidence remain mandatory.
