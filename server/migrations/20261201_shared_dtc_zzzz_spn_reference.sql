-- Reference-only candidate parameters. SPN without FMI is not a DTC.
create table if not exists diagnostic_spn_reference_candidates (
  id text primary key,
  spn integer not null check (spn >= 0 and spn <= 524287),
  system_name text not null,
  title_ru text not null,
  source_url text not null,
  source_locator text not null,
  review_state text not null default 'pending' check (review_state in ('pending','accepted','rejected')),
  created_at timestamptz not null default now()
);
create index if not exists diagnostic_spn_reference_candidates_spn on diagnostic_spn_reference_candidates(spn);
