-- #394: one diagnostic_codes dictionary; no duplicated editable descriptions.
-- Publication is explicit, tied to the exact content and applicability digest.
create table if not exists diagnostic_code_applicability (
  id text primary key,
  protocol text not null,
  make text not null,
  ecu text not null,
  code text not null,
  vehicle_kind text not null check (vehicle_kind in ('truck','trailer','component')),
  vehicle_make text not null,
  vehicle_model text not null,
  generation text not null default '',
  year_from integer,
  year_to integer,
  component_variant text not null default '',
  system_name text not null,
  evidence_url text not null,
  check (year_from is null or year_to is null or year_from <= year_to),
  foreign key (protocol, make, ecu, code) references diagnostic_codes(protocol, make, ecu, code) on delete cascade
);
create index if not exists diagnostic_code_applicability_dtc on diagnostic_code_applicability(protocol, make, ecu, code);
create index if not exists diagnostic_code_applicability_vehicle on diagnostic_code_applicability(vehicle_kind, vehicle_make, vehicle_model);
create table if not exists diagnostic_code_publication (
  protocol text not null,
  make text not null,
  ecu text not null,
  code text not null,
  content_sha256 text not null,
  audience text not null check (audience in ('driver','master')),
  permission_basis text not null,
  approved_at timestamptz not null default now(),
  primary key (protocol, make, ecu, code),
  foreign key (protocol, make, ecu, code) references diagnostic_codes(protocol, make, ecu, code) on delete cascade
);
-- No existing pilot or candidate rows are automatically published.
