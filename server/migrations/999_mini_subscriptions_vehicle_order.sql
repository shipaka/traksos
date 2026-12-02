alter table mini_private_reports add column if not exists diagnostic_order_id text;
create index if not exists mini_private_reports_order_idx on mini_private_reports(owner_id,diagnostic_order_id,observed_at desc,id desc);
