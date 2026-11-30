-- INACTIVE candidate. Depends on #345 and a verified organization SKU catalog.
-- Do not apply without reviewing FK/retention policy and real ACL adapters.
create table fleet_own_stock_streams (
  organization_id uuid not null references fleet_organizations(id),
  sku_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,sku_id)
);
create table fleet_own_stock_events (
  organization_id uuid not null,
  sku_id uuid not null,
  sequence integer not null check (sequence between 1 and 10000),
  event_id uuid not null,
  actor_id uuid not null references users(id),
  at_ms bigint not null check (at_ms between 0 and 9007199254740991),
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  primary key (organization_id,sku_id,sequence),
  unique (organization_id,sku_id,event_id),
  foreign key (organization_id,sku_id)
    references fleet_own_stock_streams(organization_id,sku_id)
);
-- Add canonical org+SKU FK when the catalog schema is verified.
-- No supplier stock, cost or accounting data in these tables.
-- Append-only application writes; database grants/retention remain release gates.
