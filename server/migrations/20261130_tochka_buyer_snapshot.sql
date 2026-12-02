-- Exact submitted details, not verified legal identity or bank settlement.
-- Existing documents stay NULL: never fabricate historical details.
alter table tochka_invoice_documents add column if not exists buyer_snapshot jsonb;
alter table tochka_invoice_documents add column if not exists snapshot_payer_id uuid;
alter table tochka_invoice_documents add constraint tochka_buyer_snapshot_pair
  check ((buyer_snapshot is null and snapshot_payer_id is null) or
    (buyer_snapshot is not null and snapshot_payer_id is not null
      and jsonb_typeof(buyer_snapshot) = 'object'
      and (buyer_snapshot->'buyer'->>'taxCode' = buyer_inn) is true));

create or replace function traksos_preserve_tochka_buyer_snapshot() returns trigger
language plpgsql as $$
begin
  if new.buyer_snapshot is distinct from old.buyer_snapshot
    or new.snapshot_payer_id is distinct from old.snapshot_payer_id
    or (old.buyer_snapshot is not null and
      (new.buyer_inn is distinct from old.buyer_inn
      or new.invoice_number is distinct from old.invoice_number
      or new.order_id is distinct from old.order_id
      or new.payment_id is distinct from old.payment_id
      or new.total_kopecks is distinct from old.total_kopecks)) then
    raise exception 'Invoice historical snapshot cannot be rewritten' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists tochka_preserve_buyer_snapshot on tochka_invoice_documents;
create trigger tochka_preserve_buyer_snapshot before update on tochka_invoice_documents
  for each row execute function traksos_preserve_tochka_buyer_snapshot();
