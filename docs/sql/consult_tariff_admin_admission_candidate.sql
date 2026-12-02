-- CANDIDATE ONLY. No live migration or policy activation.
-- One row per lane and identity, no unbounded per-request history.
create table consult_tariff_admin_admission (
  lane text not null check(lane in ('review','confirmation','decision')),
  scope text not null check(scope in ('global','actor','session')),
  identity text not null,
  actor_id uuid references users(id) on delete cascade,
  session_hash text references sessions(token_hash) on delete cascade,
  window_start timestamptz not null,
  used integer not null check(used between 1 and 1000),
  primary key(lane,scope,identity),
  check (
    (scope='global' and identity='*' and actor_id is null and session_hash is null)
    or (scope='actor' and actor_id is not null and session_hash is null and identity=actor_id::text)
    or (scope='session' and actor_id is not null and session_hash is not null and identity=session_hash and session_hash ~ '^[0-9a-f]{64}$')
  )
);
create index consult_tariff_admin_admission_actor on consult_tariff_admin_admission(actor_id) where actor_id is not null;
create index consult_tariff_admin_admission_session on consult_tariff_admin_admission(session_hash) where session_hash is not null;
-- Protect from generic admin writes. Session/account deletion cascades.
-- Existing canonical session cleanup must remain operational; do not delete
-- live actor/global counters to reset limits. Review restore and permissions.
