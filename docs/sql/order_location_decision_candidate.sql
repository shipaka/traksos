-- P12-01 T3 SQL candidate ONLY. Not an active migration.
-- Review retention, privileges and lock order before activation. No generic
-- order_events payload: precise location and consent need separate read ACL.
create table order_location_proposals (
  order_id uuid not null references orders(id),
  proposal_id uuid not null,
  proposal_digest text not null check (proposal_digest ~ '^[a-f0-9]{64}$'),
  order_revision text not null check (order_revision ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$'),
  authority_epoch text not null check (authority_epoch ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$'),
  proposal jsonb not null check (jsonb_typeof(proposal) = 'object'),
  issued_by uuid not null references users(id),
  issue_request_id text not null check (issue_request_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99} not null default 0 check (event_count between 0 and 3),
  applied_ms bigint check (applied_ms between 0 and 8640000000000000),
  primary key (order_id, proposal_id),
  unique (order_id, proposal_id, proposal_digest),
  unique (order_id, issued_by, issue_request_id),
  check (proposal->>'ownerId' is not null and proposal->>'ownerId'=issued_by::text),
  check (proposal->>'expiresAtMs' is not null and proposal->>'expiresAtMs'=expires_ms::text),
  check (retired_ms is null or applied_ms is null),
  check (proposal->>'orderId' is not null and proposal->>'orderId' = order_id::text),
  check (proposal->>'proposalId' is not null and proposal->>'proposalId' = proposal_id::text),
  check (proposal->>'digest' is not null and proposal->>'digest' = proposal_digest),
  check (proposal->>'orderRevision' is not null and proposal->>'orderRevision' = order_revision)
);

-- At most one non-retired and unapplied proposal per order; no clock-dependent index.
create unique index order_location_current_proposal
  on order_location_proposals(order_id) where retired_ms is null and applied_ms is null;

create table order_location_decisions (
  order_id uuid not null,
  proposal_id uuid not null,
  sequence integer not null check (sequence between 1 and 3),
  request_id text not null check (request_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$'),
  actor_id uuid not null references users(id),
  role text not null check (role in ('owner','performer')),
  action text not null check (action in ('approve','reject','cancel')),
  proposal_digest text not null,
  at_ms bigint not null check (at_ms between 0 and 8640000000000000),
  primary key (order_id, proposal_id, sequence),
  unique (order_id, proposal_id, request_id),
  foreign key (order_id, proposal_id, proposal_digest)
    references order_location_proposals(order_id, proposal_id, proposal_digest)
);
-- Runtime roles need narrowly scoped insert/read and event_count update only;
-- issuance and apply privileges require separate review. No UPDATE/DELETE of
-- decision rows or payload changes by ordinary command paths. Not enforced
-- by this standalone schema: canonical grants/triggers/retention are pending.
),
  expires_ms bigint not null check (expires_ms between 0 and 8640000000000000),
  retired_ms bigint check (retired_ms >= expires_ms and retired_ms <= 8640000000000000),
  event_count integer not null default 0 check (event_count between 0 and 3),
  applied_ms bigint check (applied_ms between 0 and 8640000000000000),
  primary key (order_id, proposal_id),
  unique (order_id, proposal_id, proposal_digest),
  check (proposal->>'orderId' is not null and proposal->>'orderId' = order_id::text),
  check (proposal->>'proposalId' is not null and proposal->>'proposalId' = proposal_id::text),
  check (proposal->>'digest' is not null and proposal->>'digest' = proposal_digest),
  check (proposal->>'orderRevision' is not null and proposal->>'orderRevision' = order_revision)
);

create table order_location_decisions (
  order_id uuid not null,
  proposal_id uuid not null,
  sequence integer not null check (sequence between 1 and 3),
  request_id text not null check (request_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$'),
  actor_id uuid not null references users(id),
  role text not null check (role in ('owner','performer')),
  action text not null check (action in ('approve','reject','cancel')),
  proposal_digest text not null,
  at_ms bigint not null check (at_ms between 0 and 8640000000000000),
  primary key (order_id, proposal_id, sequence),
  unique (order_id, proposal_id, request_id),
  foreign key (order_id, proposal_id, proposal_digest)
    references order_location_proposals(order_id, proposal_id, proposal_digest)
);
-- Runtime roles need narrowly scoped insert/read and event_count update only;
-- issuance and apply privileges require separate review. No UPDATE/DELETE of
-- decision rows or payload changes by ordinary command paths. Not enforced
-- by this standalone schema: canonical grants/triggers/retention are pending.
