-- Reference admission only: preserve the original row, provenance, and all
-- sellable-product data. Invalid legacy approvals become pending; the 042
-- reference-change trigger emits tombstones for already-synced clients.
-- Keep predicate in sync with server/src/domain/shopCatalogAdmission.ts.
select pg_advisory_xact_lock(hashtext('shop_catalog_reference_writer'));

create or replace function shop_catalog_reference_admitted(
  p_brand text, p_article text, p_name text, p_search_terms text
) returns boolean language sql immutable parallel safe as $admission$
  with public_text(value) as (
    values(coalesce(p_brand,'')),(coalesce(p_name,'')),(coalesce(p_search_terms,''))
  ), rules(vin_pattern,labeled_vin,non_freight) as (
    values(
      '(^|[^A-Za-z0-9_])[A-HJ-NPR-Za-hj-npr-z0-9]{17}($|[^A-Za-z0-9_])',
      '(^|[^A-Za-zА-Яа-яЁё0-9_])(VIN|ВИН)([ \t]*[:=#-][ \t]*|[ \t]+)([A-HJ-NPR-Za-hj-npr-z0-9][ ._/-]*){13}([0-9][ ._/-]*){3}[0-9]($|[^A-Za-z0-9_])',
      '(^|[^A-Za-zА-Яа-яЁё0-9_])((автобус|микроавтобус|электробус)[а-яё]*|легковуш[а-яё]*|легков(ой|ого|ому|ым|ом|ая|ую|ые|ых|ыми)[ \t-]+(автомобил[а-яё]*|машин[а-яё]*|авто)|бронетехник[а-яё]*|военн(ый|ого|ому|ым|ом|ая|ую|ые|ых|ыми)[ \t-]+(автомобил|машин|грузовик|техник)[а-яё]*|passenger[ -]+(cars?|vehicles?|bus(es)?)|city[ -]+bus(es)?|coach[ -]+bus(es)?|bus[ -]+chassis|for[ -]+bus(es)?|bus[ -]+only|military[ -]+vehicles?)($|[^A-Za-zА-Яа-яЁё0-9_])'
    )
  )
  select not (
    coalesce(p_article,'') ~ vin_pattern
    or coalesce(p_article,'') ~* labeled_vin
    or regexp_replace(coalesce(p_article,''),'[[:space:] ._/-]','','g') ~ vin_pattern
    or exists(select 1 from public_text where value ~ vin_pattern or value ~* labeled_vin or value ~* non_freight)
  ) from rules;
$admission$;

update shop_catalog_entries
set reviewed=false, reviewed_by=null, reviewed_at=null, updated_at=now()
where reviewed=true
  and not shop_catalog_reference_admitted(brand,article,name,search_terms);

do $constraint$
begin
  if not exists(
    select 1 from pg_constraint
    where conrelid='shop_catalog_entries'::regclass
      and conname='shop_catalog_reference_review_admission'
  ) then
    alter table shop_catalog_entries
      add constraint shop_catalog_reference_review_admission
      check (not reviewed or shop_catalog_reference_admitted(brand,article,name,search_terms))
      not valid;
  end if;
end;
$constraint$;
alter table shop_catalog_entries validate constraint shop_catalog_reference_review_admission;
