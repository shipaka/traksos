-- P9-17: own operating expense evidence only. No customer payments,
-- partner earnings, bank balances, agency transit funds or duplicated ledger.
-- Empty on migration. A controlled canonical importer is a separate stage.
create table if not exists external_expense_scopes (
  id uuid primary key default gen_random_uuid(),
  accounting_key text not null check (accounting_key ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  service_key text not null check (service_key ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  enabled boolean not null default false,
  minimum_increase_minor bigint check (minimum_increase_minor between 1 and 9007199254740991),
  increase_bps bigint check (increase_bps between 1 and 9007199254740991),
  check ((minimum_increase_minor is null) = (increase_bps is null)),
  unique (accounting_key, service_key, currency),
  unique (id, accounting_key)
);

-- Explicit server-managed read grants; role admin alone is insufficient.
create table if not exists external_expense_read_grants (
  scope_id uuid not null references external_expense_scopes(id),
  user_id uuid not null references users(id),
  granted_by uuid not null references users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (revoked_at is null or revoked_at >= granted_at),
  primary key (scope_id, user_id)
);

create table if not exists external_expense_facts (
  scope_id uuid not null,
  accounting_key text not null,
  operation_key text not null check (char_length(operation_key) between 1 and 128 and btrim(operation_key)=operation_key),
  source_ref text not null check (char_length(source_ref) between 1 and 128 and btrim(source_ref)=source_ref),
  accounting_day date not null,
  state text not null check (state in ('reconciled','pending','estimate')),
  category text not null check (category in ('fixed','variable','unclassified')),
  kind text not null check (kind in ('charge','credit')),
  amount_minor bigint not null check (amount_minor between 0 and 9007199254740991),
  recorded_at timestamptz not null default now(),
  foreign key (scope_id, accounting_key) references external_expense_scopes(id, accounting_key),
  -- Canonical posting keys must be namespaced by upstream system. A posting
  -- cannot be counted under two services/currencies in one accounting perimeter.
  primary key (accounting_key, operation_key)
);
create index if not exists external_expense_facts_window_idx
  on external_expense_facts(scope_id, accounting_day, operation_key);

create table if not exists external_expense_day_coverage (
  scope_id uuid not null references external_expense_scopes(id),
  accounting_day date not null,
  complete boolean not null default false,
  reconciliation_ref text not null check (char_length(reconciliation_ref) between 1 and 128 and btrim(reconciliation_ref)=reconciliation_ref),
  usage_unit text check (char_length(usage_unit) between 1 and 128 and btrim(usage_unit)=usage_unit),
  usage_count bigint check (usage_count between 0 and 9007199254740991),
  recorded_at timestamptz not null default now(),
  check ((usage_unit is null) = (usage_count is null)),
  primary key (scope_id, accounting_day)
);
