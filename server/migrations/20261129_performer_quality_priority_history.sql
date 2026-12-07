-- #340: advisory history only. No runtime search priority, penalty or clearance.
-- Empty foundation. A trusted writer must validate performer scope, source
-- freshness, evidence completeness, policy authorization and actor permissions.
create table performer_quality_priority_episodes (
  id uuid primary key default gen_random_uuid(),
  performer_id uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index performer_quality_priority_episodes_performer
  on performer_quality_priority_episodes(performer_id,created_at desc);

create table performer_quality_priority_events (
  episode_id uuid not null references performer_quality_priority_episodes(id) on delete cascade,
  revision integer not null check (revision>0),
  previous_revision integer,
  kind text not null check (kind in ('demotion_candidate','recovery_candidate')),
  recovery_basis text check (recovery_basis in ('corrected_findings','sustained_work')),
  policy_version text not null check (char_length(btrim(policy_version)) between 1 and 128),
  evidence_digest text not null check (evidence_digest ~ '^[0-9a-f]{64}$'),
  actor_id uuid references users(id) on delete set null,
  recorded_at timestamptz not null default now(),
  primary key (episode_id,revision),
  foreign key (episode_id,previous_revision)
    references performer_quality_priority_events(episode_id,revision),
  check ((revision=1 and previous_revision is null and kind='demotion_candidate' and recovery_basis is null)
    or (revision>1 and previous_revision is not null and previous_revision=revision-1
      and kind='recovery_candidate' and recovery_basis is not null))
);

-- Cite exact historical quality revisions, not merely current cause IDs.
-- Source deletion removes its citation, not the event: incomplete citations
-- must never be interpreted as clearance or a valid current recommendation.
create table performer_quality_priority_citations (
  episode_id uuid not null,
  event_revision integer not null,
  cause_id uuid not null,
  cause_revision integer not null,
  primary key (episode_id,event_revision,cause_id),
  foreign key (episode_id,event_revision)
    references performer_quality_priority_events(episode_id,revision) on delete cascade,
  foreign key (cause_id,cause_revision)
    references performer_quality_revisions(cause_id,revision) on delete cascade
);
create index performer_quality_priority_citations_cause
  on performer_quality_priority_citations(cause_id,cause_revision);
