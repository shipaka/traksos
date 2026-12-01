-- Candidate only. Apply after reviewed protected-store SQL; no production execution.
-- Guards are defense-in-depth; table owner/superuser can bypass them.
create function admin_audit_control_guard() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if TG_OP='DELETE' then
    raise exception 'audit control deletion prohibited';
  end if;
  if new.deployment is distinct from old.deployment or new.owner_id is distinct from old.owner_id
     or old.generation=9223372036854775807
     or new.generation<>old.generation+1 then
    raise exception 'audit control generation or identity invalid';
  end if;
  return new;
end;
$$;
create trigger admin_audit_control_guard_row
before update or delete on admin_audit_control
for each row execute function admin_audit_control_guard();

create table admin_audit_control_receipt (
  deployment text not null,
  operation_id uuid not null,
  owner_id uuid not null,
  previous_generation bigint not null check (previous_generation>0 and previous_generation<9223372036854775807),
  new_generation bigint not null check (new_generation=previous_generation+1),
  action text not null check (action in ('disable_audit','invalidate_grants')),
  control_role text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (deployment,operation_id),
  unique (deployment,new_generation),
  foreign key (deployment) references admin_audit_control(deployment)
);
create function admin_audit_control_receipt_immutable() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  raise exception 'audit control receipt mutation prohibited';
end;
$$;
create trigger admin_audit_control_receipt_no_change
before update or delete or truncate on admin_audit_control_receipt
for each statement execute function admin_audit_control_receipt_immutable();
create trigger admin_audit_control_no_truncate
before truncate on admin_audit_control
for each statement execute function admin_audit_control_receipt_immutable();
revoke all on admin_audit_control_receipt from public;
revoke all on function admin_audit_control_guard(),admin_audit_control_receipt_immutable() from public;
-- Provision a distinct, non-owner, non-superuser offline login externally.
-- Grant SELECT on control, UPDATE(generation,enabled) on control, INSERT/SELECT
-- on receipts only, and no role inheritance into runtime. Do not grant
-- UPDATE on window/key/owner, INSERT/DELETE/TRUNCATE on control, or DDL.
-- Independent key/policy publisher remains a separate reviewed procedure.
