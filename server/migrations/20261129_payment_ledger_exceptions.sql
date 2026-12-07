-- Reconciliation review evidence, not a second monetary ledger.
-- Cases remain open until a separately authorized review workflow exists.
create table if not exists payment_ledger_exception_cases (
  payment_id uuid primary key references payments(id),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create table if not exists payment_ledger_exception_evidence (
  id bigserial primary key,
  payment_id uuid not null references payment_ledger_exception_cases(payment_id) on delete cascade,
  reason text not null check (reason in ('invalid_recorded_total','linked_posting_mismatch')),
  -- Empty string explicitly means the source could not establish the amount.
  gross_recorded_minor text not null check (gross_recorded_minor='' or gross_recorded_minor ~ '^-?[0-9]+$'),
  linked_balance_minor text not null check (linked_balance_minor='' or linked_balance_minor ~ '^-?[0-9]+$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique(payment_id,reason,gross_recorded_minor,linked_balance_minor)
);
