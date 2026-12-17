-- Technical facts are distinct from supplier offers and retail pricing.
create table if not exists shop_product_technical_specs (
 product_id uuid primary key references shop_products(id) on delete cascade,
 revision uuid not null,
 attributes jsonb check(attributes is null or jsonb_typeof(attributes)='object'),
 source_note text,
 updated_at timestamptz not null default now()
);
-- Identity/description corrections invalidate technical facts rather than
-- allowing a later edit to silently restore obsolete characteristics.
create or replace function shop_revoke_technical_specs_on_identity_change() returns trigger language plpgsql as $$
begin
 if (old.category,old.name,old.brand,old.article,old.is_kit,old.spec,old.description)
 is distinct from (new.category,new.name,new.brand,new.article,new.is_kit,new.spec,new.description) then
   -- Keep a revision tombstone, including when no facts existed yet.
   -- An editor opened before the identity change must not restore old facts.
   insert into shop_product_technical_specs(product_id,revision,attributes,source_note)
     values(new.id,gen_random_uuid(),null,null)
   on conflict(product_id) do update set revision=excluded.revision,
     attributes=null,source_note=null,updated_at=now();
   update shop_product_analogs set verified=false
     where (product_id=new.id or analog_id=new.id) and verified=true;
 end if;
 return new;
end;
$$;
drop trigger if exists shop_revoke_technical_specs_on_identity_change on shop_products;
create trigger shop_revoke_technical_specs_on_identity_change after update on shop_products
 for each row execute function shop_revoke_technical_specs_on_identity_change();
