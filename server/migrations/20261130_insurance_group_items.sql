-- One immutable canonical request reference per draft vehicle.
-- Do not cascade removal from a canonical request into a retryable item.
-- A missing canonical reference fails closed in the internal service.
create table if not exists insurance_group_items (
  group_id uuid not null references insurance_group_drafts(id) on delete cascade,
  vehicle_id uuid not null,
  request_id uuid not null unique,
  created_at timestamptz not null default now(),
  primary key(group_id,vehicle_id)
);
