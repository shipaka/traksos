-- Z candidate only, not an active migration.
-- Narrow grant-signing policy, not a general role or finance ledger.
-- Separate control-plane owner; runtime must not write these rows.
create table counterparty_grant_approval_authorities (
  deployment text not null check(deployment ~ '^[A-Za-z0-9._:-]{1,120}$'),
  scope_id uuid not null,
  action text not null check(action in ('issue','revoke')),
  authority_id text not null check(authority_id ~ '^[A-Za-z0-9._:-]{1,120}$'),
  key_fingerprint text not null check(key_fingerprint ~ '^[a-f0-9]{64}$'),
  authority_epoch bigint not null check(authority_epoch>0),
  enabled boolean not null default false,
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  primary key(deployment,scope_id,action),
  check(valid_from<valid_until)
);
revoke all on counterparty_grant_approval_authorities from public;
create function counterparty_grant_approval_authority_guard() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if tg_op='DELETE' then raise exception 'approval authority deletion prohibited'; end if;
  if tg_op='INSERT' then
    if new.authority_epoch<>1 or new.enabled then raise exception 'invalid initial authority'; end if;
  else
    if new.deployment is distinct from old.deployment or new.scope_id is distinct from old.scope_id
       or new.action is distinct from old.action or old.authority_epoch=9223372036854775807
       or new.authority_epoch<>old.authority_epoch+1 then
      raise exception 'approval authority identity or generation violation';
    end if;
  end if;
  return new;
end $$;
create trigger counterparty_grant_approval_authority_guard_row
before insert or update or delete on counterparty_grant_approval_authorities
for each row execute function counterparty_grant_approval_authority_guard();
create function counterparty_grant_approval_authority_no_truncate() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  raise exception 'approval authority truncation prohibited';
end $$;
create trigger counterparty_grant_approval_authority_no_truncate
before truncate on counterparty_grant_approval_authorities
for each statement execute function counterparty_grant_approval_authority_no_truncate();
revoke all on function counterparty_grant_approval_authority_guard(),counterparty_grant_approval_authority_no_truncate() from public;
-- PostgreSQL row locking requires UPDATE privilege on at least one column.
-- Do NOT grant direct UPDATE to the application as a workaround: a scoped
-- SECURITY DEFINER read/lock function with dedicated NOLOGIN owner and exact
-- EXECUTE grants must be reviewed before activation. No grants are applied.
-- Every policy change (including disable/re-enable, key rotation) advances
-- the generation. Never delete/reset on restore. Existing already-issued
-- invoice grants have a separate lifecycle; revoking signer is not revoking them.
