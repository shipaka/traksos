-- #345: inert invitation registry; no public link, role grant or legacy migration.
-- Each invitation is bound to a specific existing personal account.
create table fleet_organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references fleet_organizations(id),
  target_user_id uuid not null references users(id),
  invited_by uuid not null references users(id),
  member_role text not null check (member_role in ('driver','mechanic')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_membership_id uuid unique references fleet_organization_memberships(id),
  revoked_at timestamptz,
  revoked_by uuid references users(id),
  check (invited_by <> target_user_id),
  check (expires_at > created_at),
  check ((accepted_at is null and accepted_membership_id is null) or
         (accepted_at is not null and accepted_membership_id is not null
           and accepted_at >= created_at and accepted_at < expires_at)),
  check ((revoked_at is null and revoked_by is null) or
         (revoked_at is not null and revoked_by is not null and revoked_at >= created_at)),
  check (accepted_at is null or revoked_at is null)
);
create index fleet_invitation_target on fleet_organization_invitations(target_user_id,created_at desc);
