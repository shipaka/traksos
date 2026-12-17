-- Existing orders retain NULL request identity; no backfill or repricing.
alter table shop_orders add column if not exists create_request_key text;
alter table shop_orders add column if not exists create_request_hash text;
create unique index if not exists shop_orders_creator_request_key_uidx
  on shop_orders(created_by,create_request_key) where create_request_key is not null;
