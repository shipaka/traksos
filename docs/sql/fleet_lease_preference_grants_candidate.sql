-- P12-07 stage Z. REVIEW ONLY; NOT an active migration.
-- Depends on approved integrated organization/membership lifecycle.
-- No default grants or seed rows. The trusted approval writer is separate.
create table fleet_lease_preference_grants (
  grant_revision uuid primary key,
  authority_epoch uuid not null unique,
  organization_id uuid not null,
  recipient_id uuid not null,
  membership_id uuid not null,
  approval_evidence_id text not null
    check (approval_evidence_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  vehicle_manifest jsonb not null
    check (case when jsonb_typeof(vehicle_manifest) = 'array'
           then jsonb_array_length(vehicle_manifest) <= 5000 else false end),
  issued_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  check (revoked_at is null or revoked_at >= issued_at)
);

-- Conservative pilot: no implicit choice between multiple organizations.
create unique index fleet_lease_preference_grants_one_live_recipient
  on fleet_lease_preference_grants(recipient_id) where revoked_at is null;

-- Retain all epochs and revisions. Only irreversible revocation is permitted.
-- The approved writer MUST acquire canonical organization/grant locks and
-- coordinate membership, vehicle and legal evidence epoch transitions.
create function fleet_lease_preference_grants_guard()
returns trigger language plpgsql as $$
begin
  if TG_OP = 'INSERT' then
    if NEW.revoked_at is not null then
      raise exception 'preference grant must start live';
    end if;
    return NEW;
  end if;
  if TG_OP = 'DELETE' or TG_OP = 'TRUNCATE' then
    raise exception 'preference grant history is immutable';
  end if;
  if OLD.revoked_at is not null or NEW.revoked_at is null or
     (to_jsonb(NEW) - 'revoked_at') is distinct from (to_jsonb(OLD) - 'revoked_at') then
    raise exception 'only irreversible preference grant revocation is allowed';
  end if;
  return NEW;
end;
$$;
create trigger fleet_lease_preference_grants_row_guard
  before insert or update or delete on fleet_lease_preference_grants
  for each row execute function fleet_lease_preference_grants_guard();
create trigger fleet_lease_preference_grants_truncate_guard
  before truncate on fleet_lease_preference_grants
  for each statement execute function fleet_lease_preference_grants_guard();

revoke all on fleet_lease_preference_grants from public;
-- Deployment review: separate read/lock service and approved writer roles;
-- PostgreSQL SELECT FOR UPDATE requires suitable UPDATE privilege. Do not
-- grant blanket rights or use a superuser/table owner in the runtime.
-- No foreign keys yet: reconcile exact integrated P12-06 identifiers,
-- retention, row policies, role privileges and erasure requirements first.
-- Trigger constraints do not protect against privileged DDL or a malicious
-- approval writer; application verification of exact manifest is mandatory.
