-- CANDIDATE ONLY. Not in server/migrations. Requires policy, schema and privilege review.
-- Publication metadata for the single existing proposed fleet_lease_contract_revisions
-- stream. Does not copy any contracts, vehicles, documents or party identities.
create table fleet_lease_contract_publications (
  organization_id text not null check (organization_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  authority_epoch text not null check (authority_epoch ~ '^[A-Za-z0-9_-]{1,128}$'),
  snapshot_revision text not null check (snapshot_revision ~ '^[A-Za-z0-9_-]{1,128}$'),
  generation integer not null check (generation > 0),
  manifest_digest text not null check (manifest_digest ~ '^[0-9a-f]{64}$'),
  approval_id text not null check (approval_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  previous_revision text,
  previous_generation integer,
  actor_id uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (organization_id, authority_epoch, snapshot_revision),
  unique (organization_id, authority_epoch, generation),
  unique (organization_id, authority_epoch, snapshot_revision, generation),
  unique (organization_id, authority_epoch, previous_revision),
  unique (organization_id, authority_epoch, approval_id),
  foreign key (organization_id, authority_epoch, previous_revision, previous_generation)
    references fleet_lease_contract_publications (organization_id, authority_epoch, snapshot_revision, generation),
  check (
    (generation = 1 and previous_revision is null and previous_generation is null)
    or
    (generation > 1 and previous_revision is not null and previous_generation is not null
      and previous_revision <> snapshot_revision and previous_generation = generation - 1)
  )
);
revoke all on fleet_lease_contract_publications from public;

create function fleet_lease_contract_publication_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'lease contract publication is immutable';
end;
$$;
create trigger fleet_lease_contract_publication_immutable
before update or delete on fleet_lease_contract_publications
for each row execute function fleet_lease_contract_publication_immutable();

-- Bootstrap generation 1 is deliberately NOT provided. An authorized migration
-- must establish the exact initial manifest, current canonical epoch and
-- independent approval, including an independently verified empty stream.
-- Application role privileges, common locks, provider and data retention need
-- review. The DBA/table owner and TRUNCATE are outside this trigger's protection.
