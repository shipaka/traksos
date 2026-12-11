-- Owner-scoped replay receipt. Retain the identity after a vehicle is deleted,
-- so a delayed retry cannot silently recreate a removed vehicle.
create table if not exists vehicle_create_receipts (
  owner_id uuid not null references users(id) on delete cascade,
  request_id uuid not null,
  payload_hash text not null,
  vehicle_id uuid not null,
  primary key (owner_id, request_id)
);
