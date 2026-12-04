-- Extend the single #345 membership registry; no global auth role.
alter table fleet_organization_memberships
  drop constraint fleet_organization_memberships_member_role_check,
  add constraint fleet_organization_memberships_member_role_check
    check (member_role in ('owner','driver','mechanic','accountant'));
alter table fleet_organization_invitations
  drop constraint fleet_organization_invitations_member_role_check,
  add constraint fleet_organization_invitations_member_role_check
    check (member_role in ('driver','mechanic','accountant'));
drop index fleet_membership_current_employee;
create unique index fleet_membership_current_employee
  on fleet_organization_memberships(user_id)
  where ended_at is null and member_role in ('driver','mechanic','accountant');

-- Explicit invoice-to-organization evidence, NOT another accounting ledger.
-- Empty on migration. No automatic backfill, public writer or production grant.
create table fleet_organization_invoice_scopes (
  payment_id uuid primary key references tochka_invoice_documents(payment_id) on delete restrict,
  organization_id uuid not null,
  legal_revision integer not null,
  bound_by uuid not null references users(id),
  bound_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  foreign key (organization_id,legal_revision)
    references fleet_organization_legal_profiles(organization_id,revision),
  check (revoked_at is null or revoked_at>=bound_at)
);
create index fleet_invoice_scope_org on fleet_organization_invoice_scopes(organization_id,payment_id)
  where revoked_at is null;
