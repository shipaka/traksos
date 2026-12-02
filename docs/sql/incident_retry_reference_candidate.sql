-- INACTIVE candidate only. Requires #335 incident_operation_source migration.
-- Extend the canonical operation row, not a second registry.
alter table incident_operations
  add column retry_ref_failure_id uuid references incident_operation_events(event_id),
  add column retry_ref_schedule_id uuid references incident_operation_events(event_id),
  add column retry_ref_attempt_id uuid,
  add column retry_ref_result_id uuid,
  add column retry_ref_reserved_at timestamptz,
  add column retry_ref_consumed_at timestamptz;
alter table incident_operations add constraint incident_retry_ref_consumed_check check (
  retry_ref_consumed_at is null or (retry_ref_reserved_at is not null
    and retry_ref_consumed_at>=retry_ref_reserved_at)
);
alter table incident_operations add constraint incident_retry_ref_complete_check check (
  (num_nonnulls(retry_ref_failure_id,retry_ref_schedule_id,retry_ref_attempt_id,
    retry_ref_result_id,retry_ref_reserved_at)=0)
  or
  (num_nonnulls(retry_ref_failure_id,retry_ref_schedule_id,retry_ref_attempt_id,
    retry_ref_result_id,retry_ref_reserved_at)=5
   and component='worker' and operation_kind='other'
   and source_key is not distinct from 'diagnostics_cleanup'
   and retry_ref_reserved_at>=started_at
   and correlation_id not in (retry_ref_failure_id,retry_ref_schedule_id,retry_ref_attempt_id,retry_ref_result_id)
   and retry_ref_failure_id not in (retry_ref_schedule_id,retry_ref_attempt_id,retry_ref_result_id)
   and retry_ref_schedule_id not in (retry_ref_attempt_id,retry_ref_result_id)
   and retry_ref_attempt_id<>retry_ref_result_id)
);
create unique index incident_retry_ref_attempt_unique on incident_operations(retry_ref_attempt_id)
  where retry_ref_attempt_id is not null;
create unique index incident_retry_ref_result_unique on incident_operations(retry_ref_result_id)
  where retry_ref_result_id is not null;

-- Preserve one committed reference across later lifecycle updates.
-- This does not protect against privileged DDL or bypass of the trigger.
create function incident_retry_ref_preserve() returns trigger language plpgsql as $$
begin
  if old.retry_ref_reserved_at is not null and
     row(new.retry_ref_failure_id,new.retry_ref_schedule_id,new.retry_ref_attempt_id,
         new.retry_ref_result_id,new.retry_ref_reserved_at)
       is distinct from
     row(old.retry_ref_failure_id,old.retry_ref_schedule_id,old.retry_ref_attempt_id,
         old.retry_ref_result_id,old.retry_ref_reserved_at) then
    raise exception 'incident retry reference is immutable';
  end if;
  if old.retry_ref_consumed_at is not null and
     new.retry_ref_consumed_at is distinct from old.retry_ref_consumed_at then
    raise exception 'incident retry admission is irreversible';
  end if;
  if old.retry_ref_consumed_at is null and new.retry_ref_consumed_at is not null and
     (old.retry_ref_reserved_at is null or old.outcome<>'failed' or
      old.disposition<>'schedule_retry' or old.retries_completed<>0) then
    raise exception 'incident retry admission requires an existing eligible reservation';
  end if;
  return new;
end;
$$;
create trigger incident_retry_ref_preserve_update
before update on incident_operations
for each row execute function incident_retry_ref_preserve();

-- FK binds event existence only; service validates correlation, event kind and time.
-- Future attempt/result events do not exist at reservation time. Exact event IDs
-- are validated by F/G; separate unique indexes are not a cross-column namespace.
-- Before activation review retention, deletion privileges, source lock order,
-- restore/failover and one-shot execution admission. No activation in this file.
