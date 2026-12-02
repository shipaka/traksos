-- INACTIVE. Requires #345 and the defect registry/photo candidates.
-- Do not apply independently. No separate defect registry.
create table fleet_inspection_sheets (
  organization_id uuid not null references fleet_organizations(id),
  vehicle_id uuid not null,
  sheet_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,vehicle_id,sheet_id)
);
create table fleet_inspection_sheet_revisions (
  organization_id uuid not null,
  vehicle_id uuid not null,
  sheet_id uuid not null,
  revision integer not null check (revision between 1 and 100),
  revision_id uuid not null,
  author_id uuid not null references users(id),
  recorded_at_ms bigint not null check (recorded_at_ms between 0 and 9007199254740991),
  state text not null check (state in ('draft','confirmed')),
  content jsonb not null check (jsonb_typeof(content)='object'),
  confirmation_note text,
  check ((state='confirmed' and confirmation_note is not null and length(btrim(confirmation_note)) between 1 and 2000)
    or (state='draft' and confirmation_note is null)),
  primary key (organization_id,vehicle_id,sheet_id,revision),
  unique (organization_id,vehicle_id,sheet_id,revision_id),
  foreign key (organization_id,vehicle_id,sheet_id)
    references fleet_inspection_sheets(organization_id,vehicle_id,sheet_id)
);
-- Historical snapshots must be retained. No in-place revision update.
-- Enforce database permissions and retention policy before activation.
