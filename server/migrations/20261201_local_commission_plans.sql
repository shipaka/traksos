-- Staged local commission plans. Deliberately separate from the service-wide
-- commission_campaigns registry: legacy readers cannot apply local rates.
-- "approved" means a reviewed proposal, NOT active commercial terms.
create table local_commission_plans (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references users(id),
  request_key uuid not null,
  service text not null check(service in ('electric','air','autonomy','tyre','hydraulics','diag','tow')),
  region text not null,
  zone text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  from_hour integer,
  until_hour integer,
  worker_rate_bps integer not null check(worker_rate_bps between 0 and 500),
  reason text not null check(length(btrim(reason)) between 10 and 500),
  state text not null default 'draft' check(state in ('draft','approved','stopped')),
  revision integer not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  approved_at timestamptz,
  approved_by uuid references users(id),
  approval_reason text,
  stopped_at timestamptz,
  stopped_by uuid references users(id),
  stop_reason text,
  unique(created_by,request_key),
  check((region='spb' and zone='spb') or (region='lo' and zone in ('kad30','gat','tos','vyb','lug','kir','ust'))),
  check(ends_at>starts_at and ends_at-starts_at<=interval '31 days'),
  check((from_hour is null and until_hour is null) or
    (from_hour is not null and until_hour is not null and from_hour between 0 and 23 and until_hour between 0 and 23 and from_hour<>until_hour)),
  check((approved_at is null and approved_by is null and approval_reason is null) or
    (approved_at is not null and approved_by is not null and approval_reason is not null
      and approved_at>=created_at and approved_at<starts_at and length(btrim(approval_reason)) between 10 and 500)),
  check((stopped_at is null and stopped_by is null and stop_reason is null) or
    (stopped_at is not null and stopped_by is not null and stop_reason is not null
      and stopped_at>=coalesce(approved_at,created_at) and length(btrim(stop_reason)) between 10 and 500)),
  check((state='draft' and revision=1 and approved_at is null and stopped_at is null) or
    (state='approved' and revision=2 and approved_at is not null and stopped_at is null) or
    (state='stopped' and stopped_at is not null and ((revision=2 and approved_at is null) or (revision=3 and approved_at is not null))))
);
create index local_commission_plans_scope on local_commission_plans(service,region,zone,starts_at,ends_at) where state='approved';
create function local_commission_plan_guard() returns trigger language plpgsql as $$
begin
  if tg_op='DELETE' then raise exception 'local commission plan history is immutable'; end if;
  if (to_jsonb(new)-array['state','revision','approved_at','approved_by','approval_reason','stopped_at','stopped_by','stop_reason'])
    is distinct from
    (to_jsonb(old)-array['state','revision','approved_at','approved_by','approval_reason','stopped_at','stopped_by','stop_reason']) then
    raise exception 'local commission plan terms are immutable';
  end if;
  if new.revision<>old.revision+1 or old.state='stopped' or
     not ((old.state='draft' and new.state in ('approved','stopped')) or (old.state='approved' and new.state='stopped')) then
    raise exception 'invalid local commission plan transition';
  end if;
  if old.approved_at is not null and
    (new.approved_at,new.approved_by,new.approval_reason) is distinct from
    (old.approved_at,old.approved_by,old.approval_reason) then
    raise exception 'local commission approval is immutable';
  end if;
  return new;
end;
$$;
create trigger local_commission_plan_immutable before update or delete on local_commission_plans
  for each row execute function local_commission_plan_guard();
