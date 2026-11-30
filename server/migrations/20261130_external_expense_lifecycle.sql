-- Domain incident lifecycle only; #338 is a projection, not a second registry.
create table if not exists external_expense_alert_grants (
  scope_id uuid not null references external_expense_scopes(id),
  user_id uuid not null references users(id),
  granted_by uuid not null references users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  check(revoked_at is null or revoked_at>=granted_at),
  primary key(scope_id,user_id)
);
create table if not exists external_expense_alert_cases (
  id text primary key check(id ~ '^external_cost_[0-9a-f]{64}$'),
  scope_id uuid not null references external_expense_scopes(id),
  baseline_start date not null, baseline_end date not null,
  current_start date not null, current_end date not null,
  check(baseline_start<baseline_end and baseline_end<=current_start and current_start<current_end),
  policy jsonb not null,
  observation jsonb not null,
  state text not null default 'open' check(state in ('open','acknowledged','resolved')),
  responsible_id uuid references users(id),
  revision bigint not null default 1 check(revision between 1 and 9007199254740991),
  appeared_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists external_expense_alert_scope_idx on external_expense_alert_cases(scope_id,state,updated_at desc,id);
create table if not exists external_expense_alert_history (
  alert_id text not null references external_expense_alert_cases(id),
  revision bigint not null,
  actor_id uuid not null references users(id),
  action text not null check(action in ('observed','changed','assign','acknowledge','resolve','reopen')),
  reason text not null,
  before_value jsonb,
  after_value jsonb not null,
  created_at timestamptz not null default now(),
  primary key(alert_id,revision)
);
drop trigger if exists external_expense_alert_history_guard on external_expense_alert_history;
create trigger external_expense_alert_history_guard before update or delete on external_expense_alert_history
for each row execute function external_expense_audit_immutable();
