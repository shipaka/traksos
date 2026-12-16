-- Legacy stations do not have confirmed dimensions; no inferred limits.
alter table service_centers add column if not exists vehicle_limits jsonb not null default '{}'::jsonb;
