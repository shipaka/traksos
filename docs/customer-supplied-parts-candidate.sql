-- REVIEW CANDIDATE ONLY. Not in server/migrations; no activation or grants.
-- Verify FK deletion/retention policy, schema name and common locks before promotion.
create table customer_supplied_part_events (
  order_id uuid not null references orders(id) on delete restrict,
  scope_epoch uuid not null,
  revision integer not null check (revision between 1 and 500),
  request_id uuid not null,
  event jsonb not null check (jsonb_typeof(event) = 'object' and octet_length(event::text) <= 100000),
  primary key (order_id, scope_epoch, revision),
  unique (order_id, scope_epoch, request_id),
  check (event->'binding'->>'orderId' is not null and event->'binding'->>'orderId' = order_id::text),
  check (event->>'scopeEpoch' is not null and event->>'scopeEpoch' = scope_epoch::text),
  check (event->'command'->>'requestId' is not null and event->'command'->>'requestId' = request_id::text),
  check (event->'command'->>'expectedRevision' is not null and event->'command'->>'expectedRevision' = (revision-1)::text)
);
-- Runtime role must be non-owner, SELECT/INSERT only; no UPDATE/DELETE/TRUNCATE,
-- no bypass role or unreviewed alternate writer. Retention/erasure procedure separate.
revoke all on customer_supplied_part_events from public;
