-- #394: evidence of alternative identifiers; not an approved/public alias.
create table if not exists diagnostic_code_alias_candidates (
  id text primary key,
  candidate_id text not null references diagnostic_code_candidates(id),
  protocol text not null,
  code text not null,
  source_url text not null,
  source_locator text not null,
  review_state text not null default 'pending' check (review_state in ('pending','accepted','rejected')),
  created_at timestamptz not null default now()
);
create index if not exists diagnostic_code_alias_candidates_lookup on diagnostic_code_alias_candidates(protocol,code);
