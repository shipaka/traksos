-- P9-04: private append-only application snapshots, never an order or roadworthiness certificate.
-- Historical vehicle identifiers survive garage deletion. Access requires a live vehicle.
create table if not exists fleet_defect_sheets (
  id uuid primary key,
  owner_id uuid not null references users(id),
  vehicle_id uuid not null,
  created_at timestamptz not null,
  unique (id, owner_id, vehicle_id)
);
create index if not exists fleet_defect_sheets_scope_idx
  on fleet_defect_sheets(owner_id, vehicle_id, id);
create table if not exists fleet_defect_sheet_revisions (
  sheet_id uuid not null,
  owner_id uuid not null,
  vehicle_id uuid not null,
  revision integer not null check (revision between 1 and 10000),
  request_id uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  snapshot jsonb not null,
  changed_at timestamptz not null,
  primary key (sheet_id, revision),
  unique (owner_id, vehicle_id, request_id),
  foreign key (sheet_id, owner_id, vehicle_id)
    references fleet_defect_sheets(id, owner_id, vehicle_id),
  check (jsonb_typeof(snapshot) = 'object'
    and (snapshot->>'sheetId' = sheet_id::text) is true
    and (snapshot->>'ownerId' = owner_id::text) is true
    and (snapshot->>'vehicleId' = vehicle_id::text) is true
    and (snapshot->>'revision' = revision::text) is true)
);
