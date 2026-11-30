alter table orders add column if not exists garage_trailer_id uuid;
alter table orders add column if not exists trailer_snapshot jsonb;
create index if not exists orders_garage_trailer_history on orders(client_id,garage_trailer_id,created_at desc,id);
