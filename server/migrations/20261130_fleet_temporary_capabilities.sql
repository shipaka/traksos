-- P9-19: empty supplemental permission metadata on existing #345 scope.
-- Never a global role, membership, vehicle assignment or financial authority.
create table fleet_temporary_capabilities (
  id uuid primary key default gen_random_uuid(),
  vehicle_scope_id uuid not null references fleet_organization_vehicle_scopes(id),
  capability text not null check(capability='maintenance_dates_read'),
  granted_by uuid not null references users(id),
  request_key uuid not null,
  duration_seconds integer not null check(duration_seconds between 60 and 2592000),
  reason text not null check(length(btrim(reason)) between 10 and 500),
  granted_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references users(id),
  revoke_reason text,
  unique(granted_by,request_key),
  check(expires_at=granted_at+duration_seconds*interval '1 second'),
  check((revoked_at is null and revoked_by is null and revoke_reason is null) or
    (revoked_at is not null and revoked_at>=granted_at and revoked_by is not null
      and revoke_reason is not null and length(btrim(revoke_reason)) between 10 and 500))
);
create index fleet_temp_capability_scope_idx on fleet_temporary_capabilities(vehicle_scope_id,capability,expires_at)
  where revoked_at is null;

-- Preserve original issuance, expiry and reason; only one irreversible
-- explicit revocation is permitted. Membership/scope invalidation is inherited.
create function fleet_temp_capability_guard() returns trigger language plpgsql as $$
begin
  if tg_op='DELETE' then raise exception 'temporary capability history is immutable'; end if;
  if old.revoked_at is not null or new.revoked_at is null or
     (to_jsonb(new)-array['revoked_at','revoked_by','revoke_reason']) is distinct from
     (to_jsonb(old)-array['revoked_at','revoked_by','revoke_reason']) then
    raise exception 'temporary capability cannot be extended or rewritten';
  end if;
  return new;
end;
$$;
create trigger fleet_temp_capability_immutable before update or delete on fleet_temporary_capabilities
  for each row execute function fleet_temp_capability_guard();
