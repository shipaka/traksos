-- #342: manual date history only. Insurance expiry remains in vehicle_service_requests.
-- Vehicle deletion removes the live link, not the historical owner's date revision.
create table if not exists fleet_maintenance_date_revisions (
  id bigserial primary key,
  owner_id uuid not null references users(id) on delete cascade,
  vehicle_id uuid references vehicles(id) on delete set null,
  kind text not null check (kind in ('maintenance','inspection')),
  due_on date,
  source text not null default 'owner_confirmed' check (source='owner_confirmed'),
  recorded_at timestamptz not null default now(),
  check (due_on is null or due_on between date '0001-01-01' and date '9999-12-31')
);
create index if not exists fleet_maintenance_date_latest_idx
  on fleet_maintenance_date_revisions(owner_id,vehicle_id,kind,id desc)
  where vehicle_id is not null;
