-- INACTIVE candidate. Review FK/retention and production database roles before migration.
-- All writes use canonical order/organization locks and order advisory lock.
create table order_contact_events (
  order_id uuid not null,
  client_id uuid not null,
  vehicle_id uuid not null,
  scope_epoch text not null check (scope_epoch ~ '^[A-Za-z0-9._:-]{1,128}$'),
  assignment_id uuid not null,
  request_id uuid not null,
  contact_id uuid not null,
  role text not null check (role in ('driver','mechanic','payer')),
  actor_id uuid not null,
  action text not null check (action in ('propose','accept','revoke')),
  revision integer not null,
  expires_ms bigint not null check (expires_ms between 0 and 8640000000000000),
  at_ms bigint not null check (at_ms between 0 and 8640000000000000),
  primary key (order_id, assignment_id, revision),
  unique (order_id, request_id),
  check (
    (action='propose' and revision=1 and actor_id=client_id and at_ms<expires_ms)
    or (action='accept' and revision=2 and actor_id=contact_id and at_ms<expires_ms)
    or (action='revoke' and revision in (2,3) and actor_id in (client_id,contact_id))
  )
);
create index order_contact_events_scope_idx
  on order_contact_events (order_id,scope_epoch,role,assignment_id,revision desc);
-- No UPDATE or DELETE in the ordinary application role. A separate controlled
-- retention/erasure process must be specified before enabling the table.
-- The unique keys alone do not ensure correct transition or single role slot:
-- transaction-level locks, shared canonical ACL/epoch and lifecycle are mandatory.
