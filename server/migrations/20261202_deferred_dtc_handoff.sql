-- Separate quarantine inbox. Not read by shared catalog, ordinary intake, or publication.
create table if not exists diagnostic_deferred_handoffs (
  packet_sha256 text primary key check (length(packet_sha256)=64),
  response_sha256 text not null check (length(response_sha256)=64),
  registry_sha256 text not null check (length(registry_sha256)=64),
  source_row integer not null check (source_row>0),
  evidence_sha256 text not null check (length(evidence_sha256)=64),
  catalog_snapshot_sha256 text not null check (length(catalog_snapshot_sha256)=64),
  protocol text not null check (protocol in ('J1939','UDS')),
  code text not null,
  scope_json text not null,
  scope_sha256 text not null check (length(scope_sha256)=64),
  operator_name text not null,
  moderator_name text not null,
  authorization_sha256 text not null unique check (length(authorization_sha256)=64),
  authorized_database text not null,
  authorized_role text not null,
  received_at timestamptz not null default now(),
  unique (registry_sha256,source_row),
  unique (protocol,code)
);
-- No grant to application roles; deployment must provision a separate restricted staging role.
-- No foreign key into canonical or generic candidate tables and no automatic promotion.
