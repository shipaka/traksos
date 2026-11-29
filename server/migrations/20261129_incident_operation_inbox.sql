-- #335: one first-open inbox announcement per registered operation.
-- Marker and existing notifications are committed in the same transaction.
-- This is not an external delivery receipt or a second notification inbox.
create table incident_admin_inbox_markers (
  correlation_id uuid primary key references incident_operations(correlation_id) on delete cascade,
  announced_at timestamptz not null default now()
);
create index incident_operations_open_inbox
  on incident_operations(updated_at,correlation_id)
  where disposition in ('manual_review','reconcile','schedule_retry');
