-- Explicit user observations, not telemetry, payment or order transitions.
create table if not exists road_connectivity_notes (
  order_id uuid not null references orders(id) on delete cascade,
  account_id uuid not null references users(id) on delete cascade,
  request_id uuid not null,
  observation text not null check (observation in ('weak','none','restored')),
  observed_at timestamptz not null,
  recorded_at timestamptz not null,
  primary key (order_id, account_id, request_id)
);
create index if not exists road_connectivity_recorded_idx
  on road_connectivity_notes(recorded_at);
