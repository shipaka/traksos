-- Separate reference-display research. Never part of electronic DTC events.
create table if not exists mini_display_research (
  group_key jsonb primary key,
  reported_max integer not null check(reported_max>0),
  status text not null default 'NEW' check(status in ('NEW','IN_REVIEW','DOCUMENTED','REJECTED')),
  evidence text not null default '',
  revision integer not null default 0 check(revision>=0),
  first_received timestamptz not null default now(),
  last_received timestamptz not null default now()
);
create index if not exists mini_display_research_recent on mini_display_research(last_received desc);
