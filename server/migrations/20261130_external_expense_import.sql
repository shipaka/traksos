-- Controlled own-expense import. No automatic grants, imports or reconciliation.
create table if not exists external_expense_write_grants (
  scope_id uuid not null references external_expense_scopes(id),
  user_id uuid not null references users(id),
  granted_by uuid not null references users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (revoked_at is null or revoked_at >= granted_at),
  primary key(scope_id,user_id)
);
alter table external_expense_day_coverage add column if not exists revision bigint not null default 0
  check (revision between 0 and 9007199254740991);

create table if not exists external_expense_import_audit (
  scope_id uuid not null references external_expense_scopes(id),
  batch_key text not null check (char_length(batch_key) between 1 and 128),
  actor_id uuid not null references users(id),
  action text not null check(action in ('import','confirm')),
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  reason text not null check(char_length(reason) between 10 and 500),
  result jsonb not null,
  changes jsonb not null,
  created_at timestamptz not null default now(),
  primary key(scope_id,batch_key)
);
create or replace function external_expense_audit_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'External expense audit is immutable';
end $$;
drop trigger if exists external_expense_audit_guard on external_expense_import_audit;
create trigger external_expense_audit_guard before update or delete on external_expense_import_audit
for each row execute function external_expense_audit_immutable();

-- Reconciled postings are immutable. Reversal/credit is a new canonical posting.
-- A pending or estimated posting may be promoted once, without changing its identity/day.
create or replace function external_expense_fact_guard() returns trigger language plpgsql as $$
begin
  if TG_OP='DELETE' then raise exception 'External expense posting cannot be deleted'; end if;
  if old.state='reconciled' or new.state<>'reconciled'
     or old.scope_id<>new.scope_id or old.accounting_key<>new.accounting_key
     or old.operation_key<>new.operation_key or old.accounting_day<>new.accounting_day then
    raise exception 'External expense posting requires compensating entry or valid promotion';
  end if;
  return new;
end $$;
drop trigger if exists external_expense_fact_guard_trigger on external_expense_facts;
create trigger external_expense_fact_guard_trigger before update or delete on external_expense_facts
for each row execute function external_expense_fact_guard();

-- Any new/promoted fact invalidates the previously certified day in the same transaction.
create or replace function external_expense_invalidate_day() returns trigger language plpgsql as $$
begin
  insert into external_expense_day_coverage(scope_id,accounting_day,complete,reconciliation_ref,revision)
  values(new.scope_id,new.accounting_day,false,'unverified:fact-change',1)
  on conflict(scope_id,accounting_day) do update set
    complete=false,reconciliation_ref='unverified:fact-change',usage_unit=null,usage_count=null,
    revision=external_expense_day_coverage.revision+1,recorded_at=now();
  return new;
end $$;
drop trigger if exists external_expense_invalidate_day_trigger on external_expense_facts;
create trigger external_expense_invalidate_day_trigger after insert or update on external_expense_facts
for each row execute function external_expense_invalidate_day();
