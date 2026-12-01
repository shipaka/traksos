-- Candidate only: after verified canonical worker membership, legal epoch,
-- resource schemas and joint plan candidate. Do not execute as migration.
create table sto_worker_schedule_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  center_id uuid not null references service_centers(id),
  legal_period_id uuid not null,
  worker_id uuid not null references users(id),
  membership_id uuid not null,
  local_day date not null,
  revision integer not null check(revision>0),
  request_id uuid not null,
  created_by uuid not null references users(id),
  created_at timestamptz not null default clock_timestamp(),
  state text not null check(state in ('work','off')),
  intervals jsonb not null check(jsonb_typeof(intervals)='array' and jsonb_array_length(intervals)<=8),
  check((state='off' and jsonb_array_length(intervals)=0) or (state='work' and jsonb_array_length(intervals)>0)),
  unique(organization_id,center_id,legal_period_id,worker_id,membership_id,local_day,revision),
  unique(organization_id,center_id,legal_period_id,created_by,request_id)
);
create function sto_worker_schedule_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'worker schedule history is immutable';
end $$;
create trigger sto_worker_schedule_immutable_trigger before update or delete on sto_worker_schedule_revisions
  for each row execute function sto_worker_schedule_immutable();
-- Full interval validation belongs to the reviewed writer; DB privileges,
-- membership FK, retention and shared lock order are release prerequisites.
