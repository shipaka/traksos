-- Owner-scoped operation receipts, written atomically with the mutation.
create table if not exists admin_operation_receipts (
  actor_id uuid not null references users(id) on delete cascade,
  operation text not null check (operation in ('bonus','developer_report')),
  request_id uuid not null,
  intent_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id,operation,request_id)
);
