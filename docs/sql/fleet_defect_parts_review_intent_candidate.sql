-- INACTIVE CANDIDATE. Apply only after reconciled P9-04/#345 schema and
-- fleet_defect_parts_evidence_candidate.sql, with reviewed runtime privileges.
create table fleet_defect_part_review_intents (
  id uuid primary key,
  organization_id uuid not null references fleet_organizations(id),
  owner_id uuid not null references users(id),
  vehicle_id uuid not null,
  sheet_id uuid not null,
  revision integer not null check (revision between 1 and 10000),
  actor_id uuid not null references users(id),
  membership_id uuid not null references fleet_organization_memberships(id),
  vehicle_scope_id uuid not null references fleet_organization_vehicle_scopes(id),
  session_hash text not null check (session_hash ~ '^[a-f0-9]{64}$'),
  request_id uuid not null,
  command_hash text not null check (command_hash ~ '^[a-f0-9]{64}$'),
  action text not null check (action in ('review','withdraw')),
  approval jsonb not null check (jsonb_typeof(approval)='object'),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  check (expires_at>created_at and expires_at<=created_at+interval '5 minutes'),
  unique (id,organization_id,owner_id,vehicle_id,sheet_id,revision,actor_id,request_id),
  foreign key (sheet_id,revision) references fleet_defect_sheet_revisions(sheet_id,revision),
  foreign key (sheet_id,owner_id,vehicle_id) references fleet_defect_sheets(id,owner_id,vehicle_id)
);
-- One intent may be consumed by one committed event only. Idempotent replay
-- returns the original event before calling the resolver.
alter table fleet_defect_part_evidence
  add constraint fleet_defect_part_evidence_intent_once unique(intent_id),
  add constraint fleet_defect_part_evidence_intent_scope
    foreign key (intent_id,organization_id,owner_id,vehicle_id,sheet_id,revision,actor_id,request_id)
    references fleet_defect_part_review_intents(id,organization_id,owner_id,vehicle_id,sheet_id,revision,actor_id,request_id);
-- No UPDATE/DELETE grant to runtime. Issuer quota and approved expiry/retention
-- job are prerequisites; used intents cannot be deleted independently.
