-- #394: immutable audit for first publication of an accepted candidate.
create table if not exists diagnostic_code_publish_log (
  candidate_id text primary key references diagnostic_code_candidates(id),
  protocol text not null,
  make text not null,
  ecu text not null,
  code text not null,
  revision text not null,
  publisher text not null,
  reason text not null,
  audience text not null check (audience in ('driver','master')),
  permission_basis text not null,
  published_at timestamptz not null default now()
);
create index if not exists diagnostic_code_review_log_key on diagnostic_code_review_log(canonical_protocol,canonical_make,canonical_ecu,canonical_code);
