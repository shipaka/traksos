-- #345: additive, EMPTY foundation. No backfill, ACL change, legal verification,
-- registration role, or transfer of existing vehicles/orders/payment data.
-- Nothing in this schema is an authorization source until an explicit cutover.
create table fleet_organizations (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);

-- Proposed legal-profile revisions. Format validation is NOT proof of legal identity.
-- A different legal entity must get a separate organization; a future verified
-- writer must enforce identity continuity and append-only revision history.
create table fleet_organization_legal_profiles (
  organization_id uuid not null references fleet_organizations(id),
  revision integer not null check (revision > 0),
  legal_kind text not null check (legal_kind in ('legal_entity','ip')),
  legal_name text not null check (length(btrim(legal_name)) between 1 and 250),
  inn text not null check (
    (legal_kind='legal_entity' and inn ~ '^[0-9]{10}$') or
    (legal_kind='ip' and inn ~ '^[0-9]{12}$')
  ),
  recorded_by uuid not null references users(id),
  recorded_at timestamptz not null default now(),
  primary key (organization_id, revision)
);

-- Personal identity stays in users.id. Ended memberships retain the original
-- organization, role and actor. No implicit permission or new global role.
create table fleet_organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references fleet_organizations(id),
  user_id uuid not null references users(id),
  member_role text not null check (member_role in ('owner','driver','mechanic')),
  started_at timestamptz not null default now(),
  granted_by uuid not null references users(id),
  ended_at timestamptz,
  ended_by uuid references users(id),
  end_reason text,
  check (
    (ended_at is null and ended_by is null and end_reason is null) or
    (ended_at is not null and ended_at >= started_at and ended_by is not null
      and end_reason is not null and length(btrim(end_reason)) between 1 and 500)
  )
);

-- Provisional single-current-membership model. Multiple employers are NOT
-- enabled. Closed historical memberships are retained and do not block rejoin.
create unique index fleet_membership_current_org_user
  on fleet_organization_memberships(organization_id,user_id)
  where ended_at is null;
create unique index fleet_membership_current_employee
  on fleet_organization_memberships(user_id)
  where ended_at is null and member_role in ('driver','mechanic');
create index fleet_membership_user_history
  on fleet_organization_memberships(user_id,started_at desc,id);
