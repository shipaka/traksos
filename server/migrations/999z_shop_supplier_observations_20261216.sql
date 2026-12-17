-- Internal, manually observed procurement data. No order placement or retail-price changes.
create table if not exists shop_suppliers (
  code text primary key check(code ~ '^[a-z][a-z0-9_-]{1,39}$'),
  name text not null check(length(name) between 2 and 120),
  created_at timestamptz not null default now()
);
insert into shop_suppliers(code,name) values('autokontinent','Автоконтинент') on conflict do nothing;
create table if not exists shop_supplier_observations (
  id uuid primary key,
  product_id uuid not null references shop_products(id),
  supplier_code text not null references shop_suppliers(code),
  supplier_article text not null,
  supplier_brand text,
  warehouse text,
  price_kopecks integer check(price_kopecks>0),
  availability text not null check(availability in ('unknown','reported_available','reported_unavailable')),
  observed_at timestamptz not null,
  source_note text not null,
  recorded_at timestamptz not null default now(),
  request_hash text not null
);
create index if not exists shop_supplier_observations_product_time_idx
  on shop_supplier_observations(product_id,observed_at desc,id);
create index if not exists shop_supplier_observations_product_supplier_time_idx
  on shop_supplier_observations(product_id,supplier_code,observed_at desc,id);
