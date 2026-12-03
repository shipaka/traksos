-- Candidate only: not in the active migrations directory.
-- One immutable attribution revision per existing expense, never a ledger entry.
create table performer_expense_allocation_versions (
  performer_id uuid not null,
  expense_id uuid not null,
  revision integer not null check (revision between 1 and 2147483647),
  request_id uuid not null,
  action text not null check (action in ('save','cancel')),
  purpose text check (purpose in ('tool','shared')),
  source_amount_minor integer not null check (source_amount_minor > 0),
  source_spent_on date not null,
  expected_reimbursement_minor integer check (expected_reimbursement_minor between 0 and source_amount_minor),
  allocations jsonb not null,
  created_at timestamptz not null default now(),
  primary key (performer_id,expense_id,revision),
  unique (performer_id,request_id),
  foreign key (performer_id,expense_id) references performer_expenses(performer_id,id) on delete cascade,
  check (jsonb_typeof(allocations)='array'),
  check ((action='save' and purpose is not null and jsonb_array_length(allocations) between 2 and 20)
    or (action='cancel' and purpose is null and expected_reimbursement_minor is null
      and allocations='[]'::jsonb))
);
-- Historical target UUIDs intentionally have no FK to orders: do not rewrite
-- an immutable attribution when an order is deleted. Never expose a target
-- identifier without current assignment authority. Application validates
-- weights, uniqueness, exact total and revision under actor/source locks.
-- Production DDL/permissions, retention and deletion policy require approval.
