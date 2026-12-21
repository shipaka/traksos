-- A decision covers one exact garage record and one SKU. No implied model-wide fit.
create table shop_fitments (
  product_id uuid not null references shop_products(id) on delete cascade,
  vehicle_id uuid references vehicles(id) on delete cascade,
  trailer_id uuid references garage_trailers(id) on delete cascade,
  evidence text not null check(length(btrim(evidence)) between 3 and 400),
  reviewed_by uuid not null references users(id),
  reviewed_at timestamptz not null default now(),
  check ((vehicle_id is null) <> (trailer_id is null)),
  unique(vehicle_id,product_id), unique(trailer_id,product_id)
);
create index shop_fitment_product on shop_fitments(product_id);
-- Edits invalidate a decision even if the old values are subsequently restored.
create function shop_invalidate_fitment() returns trigger language plpgsql as $$
begin
  if tg_table_name='vehicles' then
    delete from shop_fitments where vehicle_id=old.id;
  elsif tg_table_name='garage_trailers' then
    delete from shop_fitments where trailer_id=old.id;
  elsif tg_table_name='shop_products' then
    delete from shop_fitments where product_id=old.id;
  else
    delete from shop_fitments where product_id=coalesce(new.product_id,old.product_id);
  end if;
  return null;
end $$;
create trigger shop_vehicle_changed after update on vehicles for each row
 when ((to_jsonb(old)-'updated_at'-'driver_id') is distinct from (to_jsonb(new)-'updated_at'-'driver_id'))
 execute function shop_invalidate_fitment();
create trigger shop_trailer_changed after update on garage_trailers for each row
 when ((to_jsonb(old)-'updated_at') is distinct from (to_jsonb(new)-'updated_at'))
 execute function shop_invalidate_fitment();
create trigger shop_part_changed after update on shop_products for each row
 when ((old.brand,old.article,old.name,old.category,old.spec,old.description,old.is_kit) is distinct from
       (new.brand,new.article,new.name,new.category,new.spec,new.description,new.is_kit))
 execute function shop_invalidate_fitment();
create trigger shop_specs_changed after insert or update or delete on shop_product_technical_specs
 for each row execute function shop_invalidate_fitment();
