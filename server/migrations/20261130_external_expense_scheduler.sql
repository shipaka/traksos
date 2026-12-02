-- One explicitly configured schedule per own-expense scope. No seed or cron.
create table if not exists external_expense_scan_schedules (
  scope_id uuid primary key references external_expense_scopes(id),
  actor_id uuid not null references users(id),
  enabled boolean not null default false,
  window_days integer not null check(window_days between 1 and 366),
  cadence_days integer not null check(cadence_days between 1 and 366),
  next_end_day date not null,
  retry_after timestamptz not null default '-infinity',
  last_attempt_at timestamptz,
  last_outcome text check(last_outcome in ('unknown','no_signal','created','updated','unchanged','failed')),
  last_completed_end_day date
);
create index if not exists external_expense_scan_due_idx
  on external_expense_scan_schedules(retry_after,next_end_day,scope_id) where enabled;
