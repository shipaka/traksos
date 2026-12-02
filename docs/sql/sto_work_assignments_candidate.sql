-- P9-12 candidate only, after verified legal-period and membership source,
-- sto_branch_resources_candidate.sql (composite booking FK) and btree_gist.
-- Do not apply as a migration. No grants, staff directory or backfill.
create table sto_work_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  center_id uuid not null,
  legal_period_id uuid not null,
  request_id uuid not null,
  booking_id uuid not null,
  worker_id uuid not null references users(id),
  membership_id uuid not null,
  kind text not null check (kind in ('electric','air','engine','gearbox','brakes','chassis','tires','hydraulics','ecu','heater','other')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null references users(id),
  cancelled_at timestamptz,
  cancelled_by uuid references users(id),
  cancel_reason text,
  foreign key (booking_id,center_id) references service_bookings(id,center_id),
  unique (organization_id,center_id,legal_period_id,created_by,request_id),
  check (starts_at < ends_at and ends_at-starts_at <= interval '24 hours'),
  check ((cancelled_at is null and cancelled_by is null and cancel_reason is null) or
    (cancelled_at is not null and cancelled_at>=created_at and cancelled_by is not null
     and cancel_reason is not null and length(btrim(cancel_reason)) between 1 and 500)),
  -- A worker is one person even across branches. No foreign booking details
  -- are returned on conflict. Adjacent half-open intervals are permitted.
  exclude using gist (worker_id with =,tstzrange(starts_at,ends_at,'[)') with &&)
    where (cancelled_at is null)
);
create index sto_work_assignment_scope on sto_work_assignments
  (organization_id,center_id,legal_period_id,starts_at,id);
-- Mandatory canonical membership/organization/epoch FKs are pending #345.
-- Protect historical identity and one-way cancellation even outside the service.
create function sto_work_assignment_immutable() returns trigger language plpgsql as $$
begin
  if TG_OP='DELETE' then raise exception 'assignment history is immutable'; end if;
  if old.cancelled_at is not null or new.cancelled_at is null or
     (to_jsonb(new)-'cancelled_at'-'cancelled_by'-'cancel_reason') is distinct from
     (to_jsonb(old)-'cancelled_at'-'cancelled_by'-'cancel_reason')
  then raise exception 'invalid assignment mutation'; end if;
  return new;
end $$;
create trigger sto_work_assignment_immutable_trigger before update or delete on sto_work_assignments
  for each row execute function sto_work_assignment_immutable();
