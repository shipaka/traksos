-- Independent trailer identity, not a mutable plate or a truck's trailer_plate.
create table if not exists garage_trailers (
  id uuid primary key,
  owner_id text not null,
  brand text not null,
  model text not null default '',
  year integer,
  plate text not null default '',
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  revision integer not null default 1 check(revision>0)
);
create index if not exists garage_trailers_owner_idx on garage_trailers(owner_id,archived_at,created_at,id);
alter table mini_private_reports add column if not exists garage_trailer_id uuid;
create index if not exists mini_private_reports_trailer_idx on mini_private_reports(owner_id,garage_trailer_id,observed_at desc,id desc);
