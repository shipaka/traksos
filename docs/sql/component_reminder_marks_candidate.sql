-- INACTIVE candidate. Apply only after #345/component policy source and
-- lock order/canonical identity FKs are approved. No second notifications table.
create table fleet_component_reminder_marks(
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  component_id uuid not null,
  installation_event_id uuid not null,
  policy_revision_id uuid not null,
  recipient_id uuid not null references users(id),
  stage text not null check (
    stage in ('km_upcoming','km_reached') or
    stage ~ '^date_(0|[1-9][0-9]?|[12][0-9]{2}|3[0-5][0-9]|36[0-6])$'
  ),
  created_at timestamptz not null default now(),
  primary key(organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id,recipient_id,stage)
);
-- Mark and canonical notifications INSERT commit in the same transaction.
-- Retention and historical FK policy must be agreed before activation.
