-- Optional, self-reported operating expenses. Not accounting ledger entries.
create table performer_expenses (
  id uuid primary key default gen_random_uuid(),
  performer_id uuid not null references users(id) on delete cascade,
  request_id uuid not null,
  order_id uuid references orders(id) on delete set null,
  spent_on date not null,
  category text not null check (category in ('fuel','materials','tolls','parking','other')),
  amount_minor integer not null check (amount_minor > 0),
  created_at timestamptz not null default now(),
  unique (performer_id,request_id)
);
create index performer_expenses_period on performer_expenses(performer_id,spent_on,id);
