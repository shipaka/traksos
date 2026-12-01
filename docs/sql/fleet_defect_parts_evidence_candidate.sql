-- INACTIVE CANDIDATE. Review privileges, retention, organization FK and
-- canonical lock integration before moving to server/migrations.
create table fleet_defect_part_evidence (
  sequence bigint generated always as identity unique,
  id uuid primary key,
  organization_id uuid not null,
  owner_id uuid not null,
  vehicle_id uuid not null,
  sheet_id uuid not null,
  revision integer not null check (revision between 1 and 10000),
  line_id text not null check (line_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  actor_id uuid not null references users(id),
  request_id uuid not null,
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  previous_id uuid,
  intent_id uuid not null,
  selection jsonb not null,
  review jsonb,
  created_at timestamptz not null default clock_timestamp(),
  unique (organization_id, owner_id, vehicle_id, sheet_id, revision, actor_id, request_id),
  unique (organization_id, owner_id, vehicle_id, sheet_id, revision, line_id, id),
  foreign key (sheet_id, revision) references fleet_defect_sheet_revisions(sheet_id, revision),
  foreign key (sheet_id, owner_id, vehicle_id) references fleet_defect_sheets(id, owner_id, vehicle_id),
  foreign key (organization_id, owner_id, vehicle_id, sheet_id, revision, line_id, previous_id)
    references fleet_defect_part_evidence(organization_id, owner_id, vehicle_id, sheet_id, revision, line_id, id),
  check (previous_id is null or previous_id <> id),
  check (jsonb_typeof(selection) = 'object' and (selection->>'lineId' = line_id) is true),
  check (review is null or (
    jsonb_typeof(review) = 'object'
    and (review->>'lineId' = line_id) is true
    and (review->>'ownerId' = owner_id::text) is true
    and (review->>'vehicleId' = vehicle_id::text) is true
    and (review->>'sheetId' = sheet_id::text) is true
    and (review->>'revision' = revision::text) is true
    and (review->>'defectId' = selection->>'defectId') is true
    and (review->>'catalogPartId' = selection->>'catalogPartId') is true
    and (review->>'article' = selection->>'article') is true
    and (review->>'quantity' = selection->>'quantity') is true
  ))
);
-- At most one root and successor per exact line scope. Database constraints
-- back up compare-and-append; do not retry failed writes with a new key.
create unique index fleet_defect_part_evidence_root on fleet_defect_part_evidence
  (organization_id,owner_id,vehicle_id,sheet_id,revision,line_id) where previous_id is null;
create unique index fleet_defect_part_evidence_successor on fleet_defect_part_evidence(previous_id)
  where previous_id is not null;
create index fleet_defect_part_evidence_latest on fleet_defect_part_evidence
  (organization_id,owner_id,vehicle_id,sheet_id,revision,line_id,sequence desc);
-- Use a separate insert/read-only runtime role; forbid ordinary UPDATE/DELETE.
-- Administrative legal retention/erasure process is not defined by this DDL.
