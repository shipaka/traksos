-- Private proof of a user's exact Air send. No message text in the receipt.
create table if not exists driver_air_send_receipts (
  sender_id uuid not null references users(id) on delete cascade,
  request_id uuid not null,
  body_digest text not null,
  support_suggested boolean not null,
  created_at timestamptz not null default now(),
  primary key(sender_id, request_id)
);
