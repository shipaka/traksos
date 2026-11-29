-- Internal scan progress only; never a bank reconciliation certificate.
create table if not exists payment_ledger_scan_runs (
  id uuid primary key,
  from_date date not null,
  until_date date not null,
  batch_size integer not null check(batch_size between 1 and 100),
  state text not null default 'pending' check(state in ('pending','running','exhausted')),
  page_version integer not null default 0 check(page_version>=0),
  after_payment_id uuid,
  unknown_count bigint not null default 0 check(unknown_count>=0),
  inconsistent_count bigint not null default 0 check(inconsistent_count>=0),
  internally_linked_count bigint not null default 0 check(internally_linked_count>=0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(until_date>from_date and until_date-from_date<=366)
);
