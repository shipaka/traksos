-- CANDIDATE ONLY. No active migration, grants or production thresholds.
create table public.consult_specialty_admission (
  lane text not null check(lane in ('issue','pending_reserve','pending_read','consent','receipt')),
  scope text not null check(scope in ('global','actor','session')),
  identity text not null,
  actor_id uuid references public.users(id) on delete cascade,
  session_hash text references public.sessions(token_hash) on delete cascade,
  window_start timestamptz not null,
  used integer not null check(used between 1 and 1000),
  primary key(lane,scope,identity),
  check (
    (scope='global' and identity='*' and actor_id is null and session_hash is null)
    or (scope='actor' and actor_id is not null and session_hash is null and identity=actor_id::text)
    or (scope='session' and actor_id is not null and session_hash is not null and identity=session_hash and session_hash ~ '^[0-9a-f]{64}$')
  )
);
create index consult_specialty_admission_actor on public.consult_specialty_admission(actor_id) where actor_id is not null;
create index consult_specialty_admission_session on public.consult_specialty_admission(session_hash) where session_hash is not null;
-- Privilege, session retention and restore review required. Never clear live
-- actor/global counters simply because a session or employer changes.
