-- CANDIDATE ONLY, not an active migration.
create table next_work_consent_budget (
  lane text not null check (lane in ('read','enable','withdraw')),
  kind text not null check (kind in ('global','actor','session')),
  subject text not null,
  minute bigint not null check (minute >= 0),
  used integer not null check (used between 1 and 100000),
  primary key (lane,kind,subject),
  check ((kind='global' and subject='*') or
    (kind='actor' and subject ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') or
    (kind='session' and subject ~ '^[0-9a-f]{64}$'))
);
create index next_work_consent_budget_age_idx on next_work_consent_budget(lane,minute);
-- Retention must share next-work-consent-budget:v1:<lane> transaction lock.
-- Never remove global clock fences; no public grants. Approve retention first.
