alter table shop_orders add column if not exists garage_trailer_id uuid;
alter table shop_orders add column if not exists trailer_snapshot jsonb;
create index if not exists shop_orders_trailer_history on shop_orders(client_id,garage_trailer_id,created_at desc,id);
