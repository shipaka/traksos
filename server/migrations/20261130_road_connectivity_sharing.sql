-- Separate explicit consent; old/private notes are never shared by default.
create table if not exists road_connectivity_sharing (
  order_id uuid not null,
  account_id uuid not null,
  request_id uuid not null,
  performer_id uuid not null references users(id),
  granted_at timestamptz not null,
  revoked_at timestamptz,
  primary key(order_id,account_id,request_id),
  foreign key(order_id,account_id,request_id)
    references road_connectivity_notes(order_id,account_id,request_id) on delete cascade
);
create index if not exists road_connectivity_sharing_recipient_idx
  on road_connectivity_sharing(order_id,performer_id);
