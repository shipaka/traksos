-- A factory number does not need a product, price or inventory record.
create table shop_vehicle_oe (
 vehicle_id uuid not null references vehicles(id) on delete cascade,
 category text not null, brand text not null, article text not null, name text not null,
 evidence text not null, reviewed_by uuid not null references users(id),
 primary key(vehicle_id,category,article)
);
create function shop_reset_vehicle_oe() returns trigger language plpgsql as $$
begin
 delete from shop_vehicle_oe where vehicle_id=old.id;
 return new;
end $$;
create trigger shop_vehicle_oe_reset after update of brand,model,year,vin,engine,configuration_notes,axles,owner_id on vehicles
 for each row when (
  old.brand is distinct from new.brand or
  old.model is distinct from new.model or
  old.year is distinct from new.year or
  old.vin is distinct from new.vin or
  old.engine is distinct from new.engine or
  old.configuration_notes is distinct from new.configuration_notes or
  old.axles is distinct from new.axles or
  old.owner_id is distinct from new.owner_id
 ) execute function shop_reset_vehicle_oe();
