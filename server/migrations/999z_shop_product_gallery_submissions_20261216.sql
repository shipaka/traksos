-- Depends on 999z_shop_product_gallery_20261216.sql (lexically earlier).
create table if not exists shop_gallery_submissions (
 id uuid primary key,
 order_id uuid not null references shop_orders(id),
 product_id uuid not null references shop_products(id),
 author_id uuid not null references users(id),
 revision uuid not null,
 identity jsonb not null,
 angle text not null check(angle in ('front','rear','connector','marking','mounting','package','other')),
 image bytea check(octet_length(image)<=1500000),
 width integer not null check(width between 1 and 1600),
 height integer not null check(height between 1 and 1600),
 digest text not null,
 state text not null default 'pending' check(state in ('pending','accepted','rejected','withdrawn')),
 gallery_id uuid references shop_product_gallery(id) on delete set null,
 consent_version text not null check(consent_version='buyer-photo-v1'),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 unique(order_id,product_id,digest)
);
create index if not exists shop_gallery_submissions_queue_idx on shop_gallery_submissions(state,created_at,id);
create index if not exists shop_gallery_submissions_author_idx on shop_gallery_submissions(author_id,state);

-- Any intervening identity change invalidates pending evidence, including ABA.
create or replace function shop_invalidate_pending_buyer_photos() returns trigger language plpgsql as $$
begin
 if (old.category,old.name,old.brand,old.article,old.is_kit,old.spec,old.description)
 is distinct from (new.category,new.name,new.brand,new.article,new.is_kit,new.spec,new.description) then
  update shop_gallery_submissions set state='rejected',revision=gen_random_uuid(),image=null,reviewed_at=now()
    where product_id=new.id and state='pending';
 end if;
 return new;
end;
$$;
drop trigger if exists shop_invalidate_pending_buyer_photos on shop_products;
create trigger shop_invalidate_pending_buyer_photos after update on shop_products
 for each row execute function shop_invalidate_pending_buyer_photos();
