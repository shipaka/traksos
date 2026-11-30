-- CANDIDATE ONLY: not in server/migrations; review retention and deployment first.
-- Canonical catalog remains service_centers. This table is a review history, not a second catalog.
create table sto_entrance_corrections (
  id uuid primary key default gen_random_uuid(),
  center_id uuid not null references service_centers(id) on delete restrict,
  reporter_id uuid references users(id) on delete set null,
  request_id uuid not null,
  request_hash text not null check(length(request_hash)=64),
  base_fingerprint text not null check(length(base_fingerprint)=64),
  base_location jsonb not null,
  proposal jsonb not null,
  status text not null default 'pending' check(status in ('pending','approved','rejected','stale')),
  decision jsonb,
  reviewer_id uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique(reporter_id,request_id),
  check((status='pending' and decided_at is null and decision is null)
     or (status<>'pending' and decided_at is not null and decision is not null))
);
create unique index sto_entrance_one_pending_per_reporter_center
  on sto_entrance_corrections(center_id,reporter_id) where status='pending';
create index sto_entrance_review_queue on sto_entrance_corrections(status,created_at,id);
create index sto_entrance_center_history on sto_entrance_corrections(center_id,created_at desc,id);
