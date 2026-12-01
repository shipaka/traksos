-- #394: immutable intake of candidate evidence, not the published dictionary.
create table if not exists diagnostic_code_candidates (
  id text primary key,
  protocol text not null,
  make text not null,
  ecu text not null,
  variant text not null,
  code text not null,
  description text not null,
  source_url text not null,
  source_locator text not null,
  input_evidence text not null check (input_evidence in ('candidate','verified')),
  origin text not null,
  first_batch_sha256 text not null,
  review_state text not null default 'pending' check (review_state in ('pending','accepted','rejected')),
  created_at timestamptz not null default now()
);
create index if not exists diagnostic_code_candidates_key on diagnostic_code_candidates(protocol,make,ecu,variant,code);
