-- Explicit per-run delegation for internal review only. No schedule or default grants.
create table if not exists payment_ledger_scan_automation (
  run_id uuid primary key references payment_ledger_scan_runs(id) on delete cascade,
  enabled boolean not null default false,
  approved_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now(),
  last_served_at timestamptz
);
create index if not exists payment_ledger_scan_automation_ready
  on payment_ledger_scan_automation(last_served_at,run_id) where enabled;
