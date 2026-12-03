-- DISPOSABLE LOCAL HTTP ACCEPTANCE ONLY. Never an app migration.
-- Requires ltv_security grant, published release and staff binding candidates.
do $$
begin
 if current_database() <> 'traksos_ltv_staff_http_test' or pg_is_in_recovery() then
   raise exception 'wrong disposable LTV database';
 end if;
end;
$$;
create table ltv_security.staff_pilot_run (
 singleton boolean primary key default true check(singleton),
 run_id text not null unique check(run_id ~ '^[0-9a-f]{32}$'),
 expires_at timestamptz not null,
 enabled boolean not null default false,
 global_used integer not null default 0 check(global_used between 0 and 80)
);
create table ltv_security.staff_pilot_actor_budget (
 run_id text not null references ltv_security.staff_pilot_run(run_id),
 actor_id uuid not null references public.users(id),
 used integer not null check(used between 1 and 30),
 primary key(run_id,actor_id)
);
revoke all on ltv_security.staff_pilot_run,ltv_security.staff_pilot_actor_budget from public;
-- Intentionally no row, permissions or production policy.
-- Test fixture explicitly creates one short-lived run and synthetic release.
