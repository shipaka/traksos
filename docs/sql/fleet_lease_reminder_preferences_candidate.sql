-- Candidate only; not a migration. Coordinate canonical organization ACL first.
create table fleet_lease_reminder_preferences (
  organization_id text collate "C" not null check (organization_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  recipient_id uuid not null,
  authority_epoch text collate "C" not null check (authority_epoch ~ '^[A-Za-z0-9_-]{1,128}$'),
  revision uuid not null unique,
  enabled boolean not null,
  lead_days integer[] not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,recipient_id),
  check (cardinality(lead_days)<=12 and array_position(lead_days,null) is null),
  check (0 <= all(lead_days) and 366 >= all(lead_days)),
  check ((enabled and cardinality(lead_days)>0) or (not enabled and cardinality(lead_days)=0))
);
