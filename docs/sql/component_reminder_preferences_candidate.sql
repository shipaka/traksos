-- Candidate only. Depends on approved #345 membership schema.
alter table fleet_organization_memberships add constraint fleet_membership_recipient_identity
  unique(organization_id,id,user_id);
create table fleet_component_reminder_preferences(
  organization_id uuid not null, membership_id uuid not null, recipient_id uuid not null,
  revision integer not null check(revision>0), preferences jsonb not null check(jsonb_typeof(preferences)='object'),
  primary key(organization_id,membership_id,recipient_id),
  foreign key(organization_id,membership_id,recipient_id) references fleet_organization_memberships(organization_id,id,user_id)
);
-- Explicit internal operator enablement; no organization is enrolled by default.
create table fleet_component_reminder_runs(
  organization_id uuid primary key references fleet_organizations(id),
  enabled boolean not null default false,
  cursor text, scan_day text,
  next_run_at timestamptz not null default now(),
  lease_token uuid, lease_until timestamptz,
  check((lease_token is null)=(lease_until is null)),
  check(cursor is null or length(cursor)<=250)
);
