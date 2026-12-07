-- #340: separate human quality classification, NOT a financial or ranking mutation.
-- Empty additive schema. No legacy dispute or warranty outcome is automatically
-- treated as guilt. Runtime writer/ACL, source revalidation, appeal workflow
-- and privacy/retention review are required before activation.
create table performer_quality_causes (
  id uuid primary key default gen_random_uuid(),
  performer_id uuid references users(id) on delete set null,
  root_order_id uuid references orders(id) on delete set null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (occurred_at <= created_at)
);
create index performer_quality_causes_performer
  on performer_quality_causes(performer_id,occurred_at desc) where performer_id is not null;

-- Multiple existing records may describe the same cause. A source cannot
-- be assigned to two causes. The writer must verify performer/root identity.
-- Deleting a source removes its link, not the decision history; an unlinked
-- cause is NOT sufficient evidence for ranking.
create table performer_quality_source_links (
  id bigserial primary key,
  cause_id uuid not null references performer_quality_causes(id) on delete cascade,
  dispute_id uuid unique references mod_cases(id) on delete cascade,
  warranty_claim_id uuid unique references warranty_claims(id) on delete cascade,
  check ((dispute_id is not null) <> (warranty_claim_id is not null))
);
create index performer_quality_links_cause on performer_quality_source_links(cause_id);

-- Revision 1 starts pending. Each later revision references its immediate
-- predecessor. Future service must lock the cause, enforce legal transitions,
-- validate the live staff role and retain the source version reviewed.
-- This schema alone does not make rows immutable against direct SQL writes.
create table performer_quality_revisions (
  cause_id uuid not null references performer_quality_causes(id) on delete cascade,
  revision integer not null check (revision > 0),
  previous_revision integer,
  state text not null check (state in ('pending','confirmed','appealed','reversed')),
  severity text check (severity in ('ordinary','serious','safety')),
  performer_at_fault boolean,
  reason text not null check (char_length(btrim(reason)) between 10 and 1000),
  actor_id uuid references users(id) on delete set null,
  recorded_at timestamptz not null default now(),
  primary key (cause_id,revision),
  foreign key (cause_id,previous_revision) references performer_quality_revisions(cause_id,revision),
  check ((revision=1 and previous_revision is null and state='pending')
      or (revision>1 and previous_revision is not null and previous_revision=revision-1)),
  check ((severity is null) = (performer_at_fault is null)),
  check (state <> 'confirmed' or severity is not null)
);
