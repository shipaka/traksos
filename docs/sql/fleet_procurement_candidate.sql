-- INACTIVE: depends on approved #345 and P5-10 candidates.
create table fleet_procurement_requests (
  organization_id uuid not null references fleet_organizations(id),
  request_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,request_id)
);
create table fleet_procurement_events (
  organization_id uuid not null,
  request_id uuid not null,
  sequence integer not null check (sequence between 1 and 1000),
  event_id uuid not null,
  actor_id uuid not null references users(id),
  at_ms bigint not null check (at_ms between 0 and 9007199254740991),
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  primary key (organization_id,request_id,sequence),
  unique (organization_id,request_id,event_id),
  foreign key (organization_id,request_id) references fleet_procurement_requests(organization_id,request_id)
);
create table fleet_procurement_receipt_links (
  organization_id uuid not null,
  sku_id uuid not null,
  stock_event_id uuid not null,
  request_id uuid not null,
  line_id uuid not null,
  primary key (organization_id,sku_id,stock_event_id),
  foreign key (organization_id,request_id) references fleet_procurement_requests(organization_id,request_id),
  foreign key (organization_id,sku_id,stock_event_id)
    references fleet_own_stock_events(organization_id,sku_id,event_id)
);
-- Receipt kind/quantity, line ownership and budget rights require trusted
-- transaction adapters, not merely foreign keys.
