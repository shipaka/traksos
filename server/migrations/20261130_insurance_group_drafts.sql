-- Owner-scoped immutable selection; a draft is not an insurance request or policy.
-- No FK to vehicle IDs: a historical selection must not prevent garage deletion.
-- Every subsequent action must reauthorize the current vehicle ownership.
create table if not exists insurance_group_drafts (
  id uuid primary key,
  owner_id uuid not null references users(id) on delete cascade,
  retry_key uuid not null,
  vehicle_ids uuid[] not null,
  created_at timestamptz not null default now(),
  unique(owner_id,retry_key),
  check(cardinality(vehicle_ids)>0)
);
