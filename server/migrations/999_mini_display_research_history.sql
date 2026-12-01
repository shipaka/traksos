-- Separate audit storage, installed after 999_mini_display_research.sql.
create table if not exists mini_display_research_history (
  id uuid primary key,
  group_key jsonb not null references mini_display_research(group_key),
  actor_id text not null,
  action text not null check(action in ('REVIEW','PROPOSAL')),
  revision integer not null check(revision>0),
  decision jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists mini_display_research_history_group_idx
  on mini_display_research_history(group_key,created_at desc,id desc);
