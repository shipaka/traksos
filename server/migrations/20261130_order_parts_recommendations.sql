-- Recommendation evidence only; no purchase, fitment, stock or financial entries.
create table order_parts_recommendation_revisions (
  order_id uuid not null references orders(id) on delete cascade,
  proposal_id uuid not null,
  revision integer not null check (revision > 0),
  author_id uuid not null,
  payer_id uuid not null,
  vehicle_id uuid not null,
  assignment_at timestamptz not null,
  rows jsonb not null check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (order_id, revision),
  unique (proposal_id, revision)
);
create table order_parts_recommendation_reviews (
  order_id uuid not null,
  revision integer not null,
  reviewer_id uuid not null,
  decisions jsonb not null check (jsonb_typeof(decisions) = 'array' and jsonb_array_length(decisions) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (order_id, revision),
  foreign key (order_id, revision) references order_parts_recommendation_revisions(order_id, revision) on delete cascade
);
