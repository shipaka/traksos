-- Durable, order-scoped work proposal receipts. Never store expense text or amounts.
alter table orders add column if not exists amount_revision integer not null default 0 check(amount_revision>=0);
create table if not exists order_amount_request_receipts (
  order_id uuid not null references orders(id) on delete cascade,
  performer_id uuid not null references users(id) on delete cascade,
  request_key text not null,
  request_digest text not null,
  created_at timestamptz not null default now(),
  primary key(order_id,performer_id,request_key)
);
