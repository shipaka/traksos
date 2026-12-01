-- Immutable provenance link, not a new task, defect, repair or order.
-- No data backfill. The verified period and source authorization must be
-- supplied by the approved #345 authorizer under the same transaction.
create table fleet_report_defect_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  ownership_period_id uuid not null,
  report_id uuid not null,
  report_revision integer not null check(report_revision between 1 and 10000),
  sheet_id uuid not null,
  sheet_revision integer not null check(sheet_revision between 1 and 10000),
  defect_id text not null check(defect_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  linked_by uuid not null references users(id),
  linked_at timestamptz not null default clock_timestamp(),
  unique(report_id,report_revision,sheet_id,sheet_revision,defect_id),
  foreign key(report_id,organization_id,vehicle_id,ownership_period_id)
    references fleet_driver_reports(id,organization_id,vehicle_id,ownership_period_id),
  foreign key(report_id,report_revision)
    references fleet_driver_report_revisions(report_id,revision),
  foreign key(sheet_id,sheet_revision)
    references fleet_defect_sheet_revisions(sheet_id,revision)
);
create index fleet_report_defect_link_scope
  on fleet_report_defect_links(organization_id,vehicle_id,ownership_period_id,report_id,id);
