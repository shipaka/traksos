-- CANDIDATE ONLY. Not in migrations. Review retention and ACL before activation.
-- This is voluntary analytical evidence, not a second order status journal.
create table master_onsite_reports (
  id bigint generated always as identity primary key,
  order_id uuid not null references orders(id),
  performer_id uuid not null references users(id),
  assignment_event_id bigint not null references order_events(id),
  request_id uuid not null,
  phase text not null check (phase in ('diagnosis','repair','waiting_parts')),
  start_at timestamptz not null,
  end_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (end_at > start_at and end_at-start_at <= interval '24 hours'),
  unique (order_id,performer_id,assignment_event_id,request_id)
);
create index master_onsite_reports_scope_idx on master_onsite_reports
  (order_id,performer_id,assignment_event_id,start_at,end_at);
-- Writer serializes by canonical order row. No generic edit/delete endpoint.
-- Production migration must address privilege isolation and retention explicitly.
