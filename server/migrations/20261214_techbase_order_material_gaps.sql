-- Pilot journal for confirmed missing order reference material.
-- No order, VIN, personal identifier, customer text, or timestamp is collected.
create table if not exists techbase_order_material_gaps (
  brand_key text not null check (brand_key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  model_key text not null check (model_key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  model_year integer not null check (model_year between 1900 and 2100),
  service text not null check (service ~ '^[a-z][a-z_]{1,39}$'),
  primary key (brand_key,model_key,model_year,service)
);
