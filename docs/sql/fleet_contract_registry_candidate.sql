-- INACTIVE candidate: requires #345 organization foundation and verified
-- organization/vehicle/evidence authorization. Do not apply independently.
create table fleet_contract_streams (
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  contract_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,vehicle_id,contract_id)
);
-- Historical vehicle ID intentionally has no cascade FK. Current access is
-- controlled by the verified organization/vehicle adapter, not this table.
create table fleet_contract_revisions (
  organization_id uuid not null,
  vehicle_id uuid not null,
  contract_id uuid not null,
  revision integer not null check (revision between 1 and 1000),
  request_id uuid not null,
  actor_id uuid not null references users(id),
  effective_on date not null,
  recorded_at timestamptz not null default clock_timestamp(),
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  primary key (organization_id,vehicle_id,contract_id,revision),
  unique (organization_id,vehicle_id,contract_id,request_id),
  foreign key (organization_id,vehicle_id,contract_id)
    references fleet_contract_streams(organization_id,vehicle_id,contract_id)
);
-- No document bytes or financial terms. Immutable through the application;
-- restricted DB grants, retention and audit review are release prerequisites.

-- Durable deduplication receipt, not a notification registry. Deleting an
-- inbox message does not reset delivery eligibility. Requires retention review.
create table fleet_contract_reminder_marks (
  organization_id uuid not null,
  vehicle_id uuid not null,
  contract_id uuid not null,
  revision integer not null,
  recipient_id uuid not null references users(id),
  lead_days integer not null check (lead_days between 0 and 366),
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,vehicle_id,contract_id,revision,recipient_id,lead_days),
  foreign key (organization_id,vehicle_id,contract_id,revision)
    references fleet_contract_revisions(organization_id,vehicle_id,contract_id,revision)
);
