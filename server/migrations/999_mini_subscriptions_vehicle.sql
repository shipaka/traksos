-- A report remains private and immutable even if a vehicle is later removed.
alter table mini_private_reports add column if not exists garage_vehicle_id text;
create index if not exists mini_private_reports_garage_idx on mini_private_reports(owner_id,garage_vehicle_id,observed_at desc,id desc);
