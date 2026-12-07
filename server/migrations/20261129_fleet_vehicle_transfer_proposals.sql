-- Consent is not a transfer, legal title proof, or authorization to execute.
create table fleet_vehicle_transfer_proposals (
  id uuid primary key,
  vehicle_id uuid not null references vehicles(id),
  source_owner_id uuid not null references users(id),
  target_owner_id uuid not null references users(id),
  validity_seconds integer not null check(validity_seconds between 60 and 604800),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  withdrawn_at timestamptz,
  withdrawn_by uuid references users(id),
  invalidated_at timestamptz,
  check(source_owner_id<>target_owner_id),
  check(expires_at>created_at),
  check(accepted_at is null or (accepted_at>=created_at and accepted_at<expires_at)),
  check((withdrawn_at is null and withdrawn_by is null) or
    (withdrawn_at is not null and withdrawn_by is not null and withdrawn_at>=created_at
      and withdrawn_by in (source_owner_id,target_owner_id))),
  check(invalidated_at is null or invalidated_at>=created_at)
);
create index fleet_transfer_proposal_vehicle on fleet_vehicle_transfer_proposals(vehicle_id);
create function fleet_invalidate_transfer_proposals_on_owner_change()
returns trigger language plpgsql as $$
begin
  update fleet_vehicle_transfer_proposals
    set invalidated_at=greatest(clock_timestamp(),created_at)
    where vehicle_id=new.id and invalidated_at is null and withdrawn_at is null;
  return new;
end;
$$;
create trigger fleet_vehicle_owner_change_invalidate_proposals
  after update of owner_id on vehicles
  for each row when (old.owner_id is distinct from new.owner_id)
  execute function fleet_invalidate_transfer_proposals_on_owner_change();
