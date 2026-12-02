-- Separate provenance for scoped pending candidates; no cascade deletion of audit links.
create table if not exists diagnostic_deferred_staging_links (
  candidate_id text primary key references diagnostic_code_candidates(id),
  packet_sha256 text not null unique references diagnostic_deferred_handoffs(packet_sha256),
  scope_json text not null,
  scope_sha256 text not null check (length(scope_sha256)=64),
  authorization_sha256 text not null unique check (length(authorization_sha256)=64),
  linked_at timestamptz not null default now()
);
-- Exact scope is never reconstructed from generic make/ECU strings.
-- No automatic acceptance or publication.
