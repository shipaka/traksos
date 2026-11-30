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

-- Reassignment must invalidate existing grants even if the same performer is
-- assigned again before any read. The order mutation and revoke commit together.
create or replace function traksos_revoke_road_sharing_on_reassignment()
returns trigger language plpgsql as $$
begin
  if old.performer_id is distinct from new.performer_id then
    update road_connectivity_sharing set revoked_at=clock_timestamp()
      where order_id=new.id and revoked_at is null;
  end if;
  return new;
end;
$$;
drop trigger if exists traksos_revoke_road_sharing_on_reassignment on orders;
create trigger traksos_revoke_road_sharing_on_reassignment
  after update of performer_id on orders for each row
  execute function traksos_revoke_road_sharing_on_reassignment();
