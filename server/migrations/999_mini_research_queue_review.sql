-- Preserve immutable observations; review metadata is separate.
create table if not exists mini_research_reviews (
  group_key jsonb primary key,
  status text not null check(status in ('NEW','IN_REVIEW','VERIFIED','RELEASED','REJECTED')),
  evidence text not null default '',
  commit_sha text not null default '',
  release_code integer,
  revision integer not null check(revision>0),
  updated_at timestamptz not null default now()
);
create table if not exists mini_research_review_history (
  id uuid primary key,
  group_key jsonb not null references mini_research_reviews(group_key),
  actor_id text not null,
  revision integer not null,
  decision jsonb not null,
  created_at timestamptz not null default now(),
  unique(group_key,revision)
);
create index if not exists mini_research_group_idx on mini_research_events
  ((payload - 'id' - 'occurrences' - 'apkVersion'));
create or replace view mini_research_groups as
select payload - 'id' - 'occurrences' - 'apkVersion' as group_key,
  count(*)::text as events,
  sum((payload->>'occurrences')::bigint)::text as occurrences,
  min(received_at) as first_received, max(received_at) as last_received,
  min((payload->>'apkVersion')::integer) as first_apk,
  max((payload->>'apkVersion')::integer) as latest_apk
from mini_research_events
group by payload - 'id' - 'occurrences' - 'apkVersion';
