-- INACTIVE. Apply after fleet_internal_repair_candidate.sql.
-- All writers must take common organization lock before checking/inserting.
create table fleet_internal_repair_labor_links(
  organization_id uuid not null,vehicle_id uuid not null,repair_id uuid not null,
  line_id uuid not null,worker_id uuid not null references users(id),
  from_ms bigint not null check(from_ms>=0),
  to_ms bigint not null check(to_ms>from_ms and to_ms<=9007199254740991),
  primary key(organization_id,vehicle_id,repair_id,line_id),
  foreign key(organization_id,vehicle_id,repair_id) references fleet_internal_repairs(organization_id,vehicle_id,repair_id)
);
create index fleet_internal_repair_worker_time on fleet_internal_repair_labor_links(organization_id,worker_id,from_ms,to_ms);
-- Before enabling, verify/backfill all confirmed repairs atomically.
-- Do not infer missing history or silently skip conflicts.
