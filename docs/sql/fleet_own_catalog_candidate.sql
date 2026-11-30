-- INACTIVE. Requires #345 and existing shop_catalog_entries.
-- An internal SKU is NOT a supplier SKU, offer, price, or stock balance.
create table fleet_own_catalog (
  organization_id uuid not null references fleet_organizations(id),
  sku_id uuid not null,
  reference_id uuid not null references shop_catalog_entries(id),
  brand text not null,
  article text not null,
  name text not null,
  brand_key text not null,
  article_key text not null,
  name_key text not null,
  gtin text check (gtin is null or gtin ~ '^[0-9]{14}$'),
  registered_by uuid not null references users(id),
  registered_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,sku_id),
  unique (organization_id,reference_id),
  unique (organization_id,gtin)
);
create index fleet_own_catalog_article on fleet_own_catalog(organization_id,article_key,brand_key,sku_id);
-- Add only after catalog and stock candidates are jointly reviewed:
-- alter table fleet_own_stock_streams add foreign key (organization_id,sku_id)
--   references fleet_own_catalog(organization_id,sku_id);
-- Revisions, manual uncatalogued parts, packaging and GTIN mapping changes
-- require a separate reviewed workflow; never silently repurpose SKU.
