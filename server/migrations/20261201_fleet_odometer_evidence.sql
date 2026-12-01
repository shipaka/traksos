-- P11-03: one technical odometer evidence register, not a financial or legal
-- ownership registry. Existing vehicles gain a conservative evidence lower
-- bound at migration time; never backdate it from vehicle creation.
alter table vehicles add column fleet_odometer_scope_since timestamptz not null default now();

create table fleet_odometer_evidence (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references vehicles(id) on delete set null,
  owner_id uuid references users(id) on delete set null,
  submitted_by uuid references users(id) on delete set null,
  scope_since timestamptz not null,
  request_key uuid not null,
  observed_at timestamptz not null,
  submitted_at timestamptz not null default clock_timestamp(),
  input_unit text not null check(input_unit in ('km','mi')),
  input_value integer not null check(input_value between 0 and 100000000),
  mime text not null check(mime in ('image/jpeg','image/png','image/webp')),
  size_bytes integer not null check(size_bytes between 1000 and 1400000),
  sha256 char(64) not null,
  iv bytea not null, tag bytea not null, ciphertext bytea not null,
  status text not null default 'pending' check(status in ('pending','confirmed','rejected')),
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz,
  confirmed_km integer check(confirmed_km between 0 and 160934400),
  continuity text check(continuity in ('baseline','continuous','reset')),
  previous_id uuid references fleet_odometer_evidence(id),
  segment_id uuid references fleet_odometer_evidence(id),
  review_note text check(length(review_note) between 1 and 500),
  invalidated_at timestamptz,
  unique(vehicle_id,owner_id,submitted_by,request_key),
  check(observed_at>=scope_since and observed_at<=submitted_at),
  check(reviewed_at is null or reviewed_at>=submitted_at),
  check(invalidated_at is null or invalidated_at>=submitted_at),
  check(
    (status='pending' and reviewed_at is null and confirmed_km is null and continuity is null
      and previous_id is null and segment_id is null and review_note is null)
    or (status='rejected' and reviewed_at is not null and confirmed_km is null and continuity is null
      and previous_id is null and segment_id is null and review_note is not null)
    or (status='confirmed' and reviewed_at is not null and confirmed_km is not null
      and continuity is not null and segment_id is not null and review_note is not null
      and ((continuity='baseline' and previous_id is null and segment_id=id)
        or (continuity='reset' and previous_id is not null and segment_id=id)
        or (continuity='continuous' and previous_id is not null and segment_id<>id)))
  )
);
create index fleet_odometer_current_idx on fleet_odometer_evidence
  (vehicle_id,owner_id,observed_at,id) where invalidated_at is null;
create unique index fleet_odometer_current_confirmed_time on fleet_odometer_evidence
  (vehicle_id,owner_id,observed_at) where status='confirmed' and invalidated_at is null;
create unique index fleet_odometer_current_photo on fleet_odometer_evidence
  (vehicle_id,owner_id,sha256) where invalidated_at is null;

-- Round-trip ownership does not restore old evidence. History remains in its
-- original record, but current-owner access and report eligibility end.
create function fleet_odometer_invalidate_on_transfer() returns trigger language plpgsql as $$
begin
  new.fleet_odometer_scope_since=greatest(clock_timestamp(),old.fleet_odometer_scope_since+interval '1 microsecond');
  update fleet_odometer_evidence set invalidated_at=greatest(clock_timestamp(),submitted_at)
    where vehicle_id=old.id and invalidated_at is null;
  return new;
end;
$$;
create trigger fleet_odometer_owner_transfer before update of owner_id on vehicles
  for each row when (old.owner_id is distinct from new.owner_id)
  execute function fleet_odometer_invalidate_on_transfer();
