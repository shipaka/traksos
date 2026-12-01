-- CANDIDATE ONLY: not an active migration.
-- All writers and any cleanup must hold the same transaction advisory lock.
create table next_work_invite_hint_budget (
  kind text not null check (kind in ('global','actor','session')),
  subject text not null,
  minute bigint not null check (minute >= 0),
  used integer not null check (used between 1 and 100000),
  primary key (kind,subject),
  check (
    (kind='global' and subject='*') or
    (kind='actor' and subject ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') or
    (kind='session' and subject ~ '^[0-9a-f]{64}$')
  )
);
create index next_work_invite_hint_budget_minute_idx on next_work_invite_hint_budget(minute);
-- Never prune the global clock-fence row. Actor/session retention and DB grants
-- must be approved before installing the table. No public SQL access.
