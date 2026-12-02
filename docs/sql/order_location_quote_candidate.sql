-- P12-01 T9 SQL CANDIDATE ONLY. Not an active migration.
-- Must follow T3/T4 proposal candidate and T7 revision candidate.
create table order_location_quotes (
  order_id uuid not null references orders(id),
  owner_id uuid not null references users(id),
  request_id text not null check (request_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$'),
  quote_id uuid not null unique,
  quote jsonb not null check (jsonb_typeof(quote)='object'),
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  primary key (order_id,owner_id,request_id),
  check (quote->>'orderId' is not null and quote->>'orderId'=order_id::text),
  check (quote->>'quoteId' is not null and quote->>'quoteId'=quote_id::text),
  check (quote->>'currency' is not null and quote->>'currency'='RUB'),
  check (quote->>'verified' is not null and quote->>'verified'='true')
);
-- Ordinary application roles must not UPDATE/DELETE these rows. SELECT FOR
-- UPDATE needs separately reviewed least-privilege rights or a dedicated
-- narrowly scoped function; do not activate by granting unrestricted writes.
create function reject_location_quote_update() returns trigger language plpgsql as $$
begin
  raise exception 'location_quote_immutable';
end;
$$;
create trigger immutable_location_quote before update on order_location_quotes
  for each row execute function reject_location_quote_update();
-- Deletion/retention and prevention of request-key reuse require an approved
-- policy; no cleanup candidate yet. No active FK from proposal to quote until
-- all legacy/test candidate writers are reconciled. Add exact scoped FK before
-- release; current reader explicitly joins issue key and quote ID.
