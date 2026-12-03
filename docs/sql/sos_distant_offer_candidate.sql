-- CANDIDATE ONLY: not an active migration. Apply only to an isolated PG fixture
-- after reviewing current schema and migration allocation. No payment/assignment.
create table sos_distant_offer_versions (
  order_id uuid not null references orders(id),
  search_event_id bigint not null references order_events(id),
  offer_id uuid not null,
  revision bigint not null check (revision between 1 and 9007199254740991),
  customer_id uuid not null references users(id),
  performer_id uuid not null references users(id),
  terms jsonb not null check (jsonb_typeof(terms)='object'),
  expires_at timestamptz not null,
  primary key (offer_id,revision),
  unique (order_id,search_event_id,offer_id,revision),
  check (customer_id<>performer_id)
);
create index sos_distant_offer_order_search on sos_distant_offer_versions
  (order_id,search_event_id,offer_id,revision desc);
create table sos_distant_offer_decisions (
  order_id uuid not null,
  search_event_id bigint not null,
  offer_id uuid not null,
  revision bigint not null,
  customer_id uuid not null references users(id),
  decision text not null check (decision in ('accept','decline')),
  decided_at timestamptz not null,
  primary key (offer_id),
  foreign key (order_id,search_event_id,offer_id,revision)
    references sos_distant_offer_versions(order_id,search_event_id,offer_id,revision)
);
-- One accepted intent per failed search, irrespective of how many offers exist.
create unique index sos_distant_offer_one_accept
  on sos_distant_offer_decisions(order_id,search_event_id) where decision='accept';
-- Runtime service only inserts; no UPDATE/DELETE methods. Deployment must grant
-- only required SELECT/INSERT and protect historical records separately.

-- Exact performer consent receipt; separate from a customer's decision.
-- Only an independently authenticated performer proposal producer may insert.
-- It must lock the order before insert/withdrawal, same lock order as store.
create table sos_distant_performer_consents (
  offer_id uuid not null,
  revision bigint not null check (revision between 1 and 9007199254740991),
  order_id uuid not null references orders(id),
  performer_id uuid not null references users(id),
  terms jsonb not null check (jsonb_typeof(terms)='object'),
  consented_at timestamptz not null,
  primary key (offer_id,revision)
);
create table sos_distant_performer_withdrawals (
  offer_id uuid not null,
  revision bigint not null,
  withdrawn_at timestamptz not null,
  primary key (offer_id,revision),
  foreign key (offer_id,revision) references sos_distant_performer_consents(offer_id,revision)
);
