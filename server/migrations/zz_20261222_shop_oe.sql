-- Existing vehicle fitments may themselves be replacement parts.
alter table shop_fitments add column is_original boolean not null default false;
create index shop_vehicle_originals on shop_fitments(vehicle_id,product_id) where is_original;
create index shop_trailer_originals on shop_fitments(trailer_id,product_id) where is_original;
