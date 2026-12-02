-- Exact scope provenance for unverified scoped canonical records.
-- This migration must sort after the deferred staging links migration; no publication is granted.
create table if not exists diagnostic_deferred_canonical_links (
  candidate_id text primary key references diagnostic_code_candidates(id),
  protocol text not null,
  make text not null,
  ecu text not null,
  code text not null,
  scope_json text not null,
  scope_sha256 text not null check(length(scope_sha256)=64),
  content_sha256 text not null check(length(content_sha256)=64),
  authorization_sha256 text not null unique check(length(authorization_sha256)=64),
  accepted_at timestamptz not null default now(),
  unique(protocol,make,ecu,code),
  foreign key(protocol,make,ecu,code) references diagnostic_codes(protocol,make,ecu,code)
);
