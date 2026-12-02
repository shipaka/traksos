create table if not exists mini_shared_reports (
  id uuid primary key,
  sender_id text not null,
  report_id uuid not null,
  recipient_id text not null,
  order_id text not null,
  vehicle_id text,
  shared_at timestamptz not null default now(),
  summary jsonb not null,
  unique(sender_id,report_id),
  foreign key(sender_id,report_id) references mini_private_reports(owner_id,id) on delete cascade
);
create index if not exists mini_shared_reports_recipient_idx on mini_shared_reports(recipient_id,shared_at desc,id desc);
