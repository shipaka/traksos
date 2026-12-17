-- Separate gallery: the existing product thumbnail remains compatible.
create table if not exists shop_product_gallery (
 id uuid primary key,
 product_id uuid not null references shop_products(id) on delete cascade,
 revision uuid not null,
 angle text not null check(angle in ('front','rear','connector','marking','mounting','package','other')),
 image bytea not null check(octet_length(image)<=1500000),
 width integer not null check(width between 1 and 1600),
 height integer not null check(height between 1 and 1600),
 digest text not null,
 source_note text not null,
 rights_note text not null,
 state text not null default 'pending' check(state in ('pending','published','withdrawn')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 unique(product_id,digest)
);
create index if not exists shop_product_gallery_product_idx on shop_product_gallery(product_id,state,created_at,id);
create or replace function shop_revoke_gallery_on_identity_change() returns trigger language plpgsql as $$
begin
 if (old.category,old.name,old.brand,old.article,old.is_kit,old.spec,old.description)
 is distinct from (new.category,new.name,new.brand,new.article,new.is_kit,new.spec,new.description) then
  update shop_product_gallery set state='withdrawn',revision=gen_random_uuid(),reviewed_at=null
   where product_id=new.id and state<>'withdrawn';
 end if;
 return new;
end;
$$;
drop trigger if exists shop_revoke_gallery_on_identity_change on shop_products;
create trigger shop_revoke_gallery_on_identity_change after update on shop_products
 for each row execute function shop_revoke_gallery_on_identity_change();
