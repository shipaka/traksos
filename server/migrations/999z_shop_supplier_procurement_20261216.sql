-- Internal factual procurement attempts; never dispatch or change the customer order.
create table if not exists shop_supplier_attempts (
 id uuid primary key,
 shop_order_id uuid not null references shop_orders(id),
 product_id uuid not null references shop_products(id),
 supplier_code text not null references shop_suppliers(code),
 qty integer not null check(qty between 1 and 99),
 external_ref text,
 request_hash text not null,
 created_at timestamptz not null default now()
);
create index if not exists shop_supplier_attempts_supplier_idx on shop_supplier_attempts(supplier_code,created_at,id);
create index if not exists shop_supplier_attempts_order_idx on shop_supplier_attempts(shop_order_id,product_id);
create table if not exists shop_supplier_attempt_events (
 id uuid primary key,
 attempt_id uuid not null references shop_supplier_attempts(id),
 stage text not null check(stage in ('submitted','confirmed','assembled','transfer_started','ready','picked_up','delivered','cancelled')),
 occurred_at timestamptz not null,
 source_note text not null,
 cancel_reason text check(cancel_reason in ('supplier','buyer','platform','unknown')),
 request_hash text not null,
 recorded_at timestamptz not null default now(),
 unique(attempt_id,stage),
 check((stage='cancelled')=(cancel_reason is not null))
);
create index if not exists shop_supplier_attempt_events_order_idx on shop_supplier_attempt_events(attempt_id,occurred_at);
