-- Explicit opt-in only; an empty array disables maintenance inbox reminders.
create table if not exists fleet_maintenance_reminder_preferences (
  owner_id uuid primary key references users(id) on delete cascade,
  lead_days integer[] not null,
  updated_at timestamptz not null default now(),
  check (cardinality(lead_days)<=12 and array_position(lead_days,null) is null
    and 0<=all(lead_days) and 366>=all(lead_days))
);
create table if not exists fleet_maintenance_reminder_marks (
  revision_id bigint not null references fleet_maintenance_date_revisions(id) on delete cascade,
  lead_days integer not null check (lead_days between 0 and 366),
  created_at timestamptz not null default now(),
  primary key(revision_id,lead_days)
);
