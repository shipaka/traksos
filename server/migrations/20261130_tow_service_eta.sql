-- Operational estimates only, never a second repair or delivery status.
-- Scope is a specific consent decision; a new consent never reveals old estimates.
create table if not exists tow_service_eta_revisions (
  id uuid primary key,
  disclosure_id uuid not null,
  revision integer not null check (revision>0),
  actor_id uuid not null,
  observed_at timestamptz not null,
  estimated_arrival_at timestamptz,
  check (estimated_arrival_at is null or estimated_arrival_at>=observed_at),
  unique(disclosure_id,revision)
);
