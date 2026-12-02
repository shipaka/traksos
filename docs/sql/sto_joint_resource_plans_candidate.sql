-- Candidate only. Install/review together with both resource candidate schemas,
-- canonical legal/membership authority, and btree_gist. Not a migration.
-- Link existing plans; never a new service booking.
alter table sto_branch_bay_plans add unique(id,organization_id,center_id,legal_period_id,booking_id);
alter table sto_work_assignments add unique(id,organization_id,center_id,legal_period_id,booking_id);
create table sto_joint_resource_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  center_id uuid not null,
  legal_period_id uuid not null,
  booking_id uuid not null,
  bay_plan_id uuid not null unique,
  assignment_id uuid not null unique,
  request_id uuid not null,
  created_by uuid not null references users(id),
  created_at timestamptz not null default clock_timestamp(),
  payload jsonb not null,
  prior_pair_id uuid unique,
  cancelled_at timestamptz,
  cancelled_by uuid references users(id),
  cancel_request_id uuid,
  cancel_reason text,
  unique (id,organization_id,center_id,legal_period_id,booking_id),
  unique (organization_id,center_id,legal_period_id,created_by,request_id),
  unique (organization_id,center_id,legal_period_id,cancelled_by,cancel_request_id),
  foreign key (bay_plan_id,organization_id,center_id,legal_period_id,booking_id)
    references sto_branch_bay_plans(id,organization_id,center_id,legal_period_id,booking_id),
  foreign key (assignment_id,organization_id,center_id,legal_period_id,booking_id)
    references sto_work_assignments(id,organization_id,center_id,legal_period_id,booking_id),
  foreign key (prior_pair_id,organization_id,center_id,legal_period_id,booking_id)
    references sto_joint_resource_plans(id,organization_id,center_id,legal_period_id,booking_id),
  check (prior_pair_id is null or prior_pair_id<>id),
  check ((cancelled_at is null and cancelled_by is null and cancel_request_id is null and cancel_reason is null) or
    (cancelled_at is not null and cancelled_at>=created_at and cancelled_by is not null and cancel_request_id is not null
     and cancel_reason is not null and length(btrim(cancel_reason)) between 1 and 500))
);
create function sto_joint_resource_immutable() returns trigger language plpgsql as $$
begin
  if TG_OP='DELETE' then raise exception 'joint plan history is immutable'; end if;
  if old.cancelled_at is not null or new.cancelled_at is null or
     (to_jsonb(new)-'cancelled_at'-'cancelled_by'-'cancel_request_id'-'cancel_reason') is distinct from
     (to_jsonb(old)-'cancelled_at'-'cancelled_by'-'cancel_request_id'-'cancel_reason')
  then raise exception 'invalid joint plan mutation'; end if;
  return new;
end $$;
create trigger sto_joint_resource_immutable_trigger before update or delete on sto_joint_resource_plans
  for each row execute function sto_joint_resource_immutable();
-- Paired child cancellation is coordinated by the application. Review DB
-- grants/constraints and all out-of-band lifecycle writers before activation.
