-- P11-13 inactive candidate. Requires the canonical #345 organization
-- and membership schema, plus verified legal epoch and grants at runtime.
-- legal_epoch is an opaque authoritative period key, NOT a legal profile
-- inferred from INN or creator. No automatic transfer to another epoch.
create table shop_org_brand_preference_revisions (
  organization_id uuid not null references fleet_organizations(id),
  legal_epoch text not null check (legal_epoch ~ '^[A-Za-z0-9._:-]{1,128}$'),
  category text not null check (char_length(category) between 1 and 30),
  revision integer not null check (revision>0),
  request_id uuid not null,
  actor_id uuid not null references users(id),
  membership_id uuid not null references fleet_organization_memberships(id),
  authority_revision text not null check (authority_revision ~ '^[A-Za-z0-9._:-]{1,128}$'),
  brands text[] not null check (cardinality(brands)<=12 and array_position(brands,null) is null),
  created_at timestamptz not null default now(),
  primary key(organization_id,legal_epoch,category,revision),
  unique(organization_id,legal_epoch,request_id)
);
-- Runtime validates exact membership/user/organization under lock. Before
-- activation, review composite FK or trigger and DB grants for append-only
-- writes and historical retention; no active migration or ACL here.
