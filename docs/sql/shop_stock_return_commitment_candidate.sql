-- P12-13-E candidate only. Apply after canonical receiving events and
-- stock schemas, in a reviewed migration, never as standalone production SQL.
alter table shop_receiving_events
  add column stock_return_pair_state text,
  add column stock_return_pair_digest text,
  add constraint shop_receiving_stock_return_pair_shape check (
    (stock_return_pair_state is null and stock_return_pair_digest is null)
    or (stock_return_pair_state is not null and stock_return_pair_state='pending'
        and stock_return_pair_digest is null and payload->>'kind' is not distinct from 'return')
    or (stock_return_pair_state is not null and stock_return_pair_state='sealed'
        and stock_return_pair_digest is not null
        and stock_return_pair_digest ~ '^[0-9a-f]{64}$'
        and payload->>'kind' is not distinct from 'return')
  );
create function shop_receiving_stock_return_transition() returns trigger
language plpgsql as $$
begin
  if TG_OP='INSERT' then
    if NEW.stock_return_pair_state='sealed' then
      raise exception 'stock return seal requires pending row' using errcode='23514';
    end if;
    return NEW;
  elsif TG_OP='DELETE' then
    if OLD.stock_return_pair_state is not null then
      raise exception 'paired receiving event is immutable' using errcode='23514';
    end if;
    return OLD;
  end if;
  -- No backfill or replacement of a seal; all original event fields remain
  -- immutable, including request digest and original attestation.
  if OLD.stock_return_pair_state is distinct from 'pending'
      or NEW.stock_return_pair_state is distinct from 'sealed'
      or OLD.stock_return_pair_digest is not null
      or NEW.stock_return_pair_digest is null
      or (to_jsonb(OLD)-'stock_return_pair_state'-'stock_return_pair_digest')
         is distinct from (to_jsonb(NEW)-'stock_return_pair_state'-'stock_return_pair_digest') then
    raise exception 'invalid receiving event update' using errcode='23514';
  end if;
  return NEW;
end $$;
create trigger shop_receiving_stock_return_transition_guard
before insert or update or delete on shop_receiving_events
for each row execute function shop_receiving_stock_return_transition();

create function shop_receiving_stock_return_complete() returns trigger
language plpgsql as $$
begin
  if NEW.stock_return_pair_state is not null and not exists (
    select 1 from shop_receiving_events e where e.order_id=NEW.order_id
      and e.sequence=NEW.sequence and e.event_id=NEW.event_id
      and e.stock_return_pair_state='sealed' and e.stock_return_pair_digest is not null
  ) then
    raise exception 'stock return seal incomplete' using errcode='23514';
  end if;
  return null;
end $$;
create constraint trigger shop_receiving_stock_return_complete_guard
after insert or update on shop_receiving_events
deferrable initially deferred for each row
execute function shop_receiving_stock_return_complete();

-- Restrict table owner, TRUNCATE, DDL and UPDATE privileges before enabling.
-- These guards enforce the metadata transition, not physical provenance,
-- cross-stream authorization or digest correctness against arbitrary SQL.
-- Only the reviewed paired writer may insert pending or perform the seal.
-- No data backfill; legacy returns remain unconfirmed by this mechanism.
