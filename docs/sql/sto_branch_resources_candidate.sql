-- P9-12 candidate only. Not a runtime migration. Do not execute before
-- canonical organization/center legal epoch, writer ACL and PG acceptance.
-- Existing service_centers and service_bookings remain the sources of truth.
-- organization/epoch FKs require the verified canonical legal binding from #345.
create table sto_branch_bays (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  center_id uuid not null references service_centers(id),
  legal_period_id uuid not null,
  label text not null check (length(btrim(label)) between 1 and 120),
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  created_by uuid not null references users(id),
  request_id uuid not null,
  unique (organization_id,center_id,legal_period_id,created_by,request_id),
  check (retired_at is null or retired_at >= created_at),
  unique (id,center_id,legal_period_id,organization_id)
);
create unique index sto_branch_active_bay_label on sto_branch_bays
  (center_id,legal_period_id,lower(btrim(label))) where retired_at is null;

-- For the final migration, confirm index ownership and reuse an existing
-- compatible unique constraint if present; never modify booking identity.
create unique index sto_resource_booking_center_candidate on service_bookings(id,center_id);

-- Append-only observations. Unknown or external occupation is representable
-- without fabricating a TrakSOS booking. A writer must enforce epoch/ACL,
-- observation timestamps, immutable scope, deduplication and audit.
create table sto_branch_bay_observations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  center_id uuid not null,
  legal_period_id uuid not null,
  bay_id uuid not null,
  booking_id uuid,
  state text not null check (state in ('free','occupied','unavailable')),
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid not null references users(id),
  request_id uuid not null,
  expected_observation_id uuid references sto_branch_bay_observations(id),
  unique (organization_id,center_id,legal_period_id,recorded_by,request_id),
  check (observed_at <= recorded_at),
  check (state='occupied' or booking_id is null),
  foreign key (bay_id,center_id,legal_period_id,organization_id)
    references sto_branch_bays(id,center_id,legal_period_id,organization_id),
  foreign key (booking_id,center_id) references service_bookings(id,center_id)
);
create index sto_branch_bay_observation_latest on sto_branch_bay_observations
  (bay_id,observed_at desc,id);
-- Planned slots, not actual occupation or auto-confirmed booking.
-- Final writer must serialize conflicting writes by legal scope + bay + booking
-- and check half-open interval overlaps in the same transaction. The exclusion
-- constraints below require approved btree_gist provisioning; do not activate
-- a plan writer or this candidate without them.
create table sto_branch_bay_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  center_id uuid not null,
  legal_period_id uuid not null,
  bay_id uuid not null,
  booking_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references users(id),
  request_id uuid not null,
  unique (organization_id,center_id,legal_period_id,created_by,request_id),
  cancelled_at timestamptz,
  cancelled_by uuid references users(id),
  cancel_reason text,
  check ((cancelled_at is null and cancel_reason is null) or
         (cancelled_at is not null and length(btrim(cancel_reason)) between 1 and 500 and cancel_reason is not null)),
  check (starts_at < ends_at),
  check ((cancelled_at is null and cancelled_by is null) or
         (cancelled_at is not null and cancelled_at >= created_at and cancelled_by is not null)),
  foreign key (bay_id,center_id,legal_period_id,organization_id)
    references sto_branch_bays(id,center_id,legal_period_id,organization_id),
  foreign key (booking_id,center_id) references service_bookings(id,center_id),
  exclude using gist (bay_id with =,tstzrange(starts_at,ends_at,'[)') with &&)
    where (cancelled_at is null),
  exclude using gist (booking_id with =,tstzrange(starts_at,ends_at,'[)') with &&)
    where (cancelled_at is null)
);
-- No employee table: use existing users and future verified membership/ACL.
-- No data backfill, automatic slot reservations, financial or legacy route changes.
