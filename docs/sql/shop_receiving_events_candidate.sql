-- P12-13 candidate only; outside active migrations.
-- Existing shop order is the stream root. No stock/claim/payment ledger.
create table shop_receiving_events (
  order_id uuid not null references shop_orders(id) on delete restrict,
  sequence integer not null check (sequence between 1 and 200),
  event_id uuid not null,
  actor_id uuid not null references users(id) on delete restrict,
  legal_scope text not null check (legal_scope ~ '^[A-Za-z0-9._:-]{1,128}$'),
  authority_revision text not null check (authority_revision ~ '^[A-Za-z0-9._:-]{1,128}$'),
  snapshot_hash text not null check (snapshot_hash ~ '^[0-9a-f]{64}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  event_hash text not null check (event_hash ~ '^[0-9a-f]{64}$'),
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  attestation_id uuid not null,
  created_at timestamptz not null default now(),
  primary key(order_id,sequence),
  unique(order_id,event_id),
  unique(attestation_id),
  check (payload->>'orderId'=order_id::text and payload->>'eventId'=event_id::text
    and payload->>'actorId'=actor_id::text and payload->>'sequence'=sequence::text)
);
-- Runtime serializes on the existing shop_orders row. No UPDATE/DELETE in
-- service. Before activation, review append-only DB grants/retention and
-- authoritative attestation FK/verification lifecycle; no new evidence store.
