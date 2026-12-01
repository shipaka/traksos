-- P9-19: empty supplemental access, NOT a global staff role or a new task registry.
-- Initial proposed capability is a redacted status count of existing expense alerts.
create table platform_staff_temporary_grants (
  id uuid primary key default gen_random_uuid(),
  scope_id uuid not null references external_expense_scopes(id),
  subject_id uuid not null references users(id),
  issuer_id uuid not null references users(id),
  request_key uuid not null,
  capability text not null check(capability='external_cost_alert_summary_read'),
  duration_seconds integer not null check(duration_seconds between 60 and 2592000),
  reason text not null check(length(btrim(reason)) between 10 and 500),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  ended_at timestamptz,
  end_kind text check(end_kind in ('revoked','account_changed','scope_changed','issuer_grant_changed')),
  ended_by uuid references users(id),
  end_reason text,
  unique(issuer_id,request_key),
  check(subject_id<>issuer_id),
  check(expires_at=issued_at+duration_seconds*interval '1 second'),
  check((ended_at is null and end_kind is null and ended_by is null and end_reason is null) or
    (ended_at is not null and ended_at>=issued_at and end_kind is not null and
      ((end_kind='revoked' and ended_by=issuer_id and end_reason is not null and length(btrim(end_reason)) between 10 and 500)
       or (end_kind<>'revoked' and ended_by is null and end_reason is null))))
);
create index platform_staff_temp_subject on platform_staff_temporary_grants(subject_id,scope_id,expires_at) where ended_at is null;
create index platform_staff_temp_issuer on platform_staff_temporary_grants(issuer_id,scope_id) where ended_at is null;
create index platform_staff_temp_scope on platform_staff_temporary_grants(scope_id) where ended_at is null;

create function platform_staff_temp_immutable() returns trigger language plpgsql as $$
begin
  if tg_op='DELETE' then raise exception 'temporary staff grant history is immutable'; end if;
  if old.ended_at is not null or new.ended_at is null or
     (to_jsonb(new)-array['ended_at','end_kind','ended_by','end_reason']) is distinct from
     (to_jsonb(old)-array['ended_at','end_kind','ended_by','end_reason']) then
    raise exception 'temporary staff grant cannot be rewritten or renewed';
  end if;
  return new;
end;
$$;
create trigger platform_staff_temp_history_guard before update or delete on platform_staff_temporary_grants
  for each row execute function platform_staff_temp_immutable();

-- Invalidation is irreversible even if the previous role, account or scope is
-- restored. System invalidation does not invent a human actor.
create function platform_staff_temp_account_change() returns trigger language plpgsql as $$
begin
  update platform_staff_temporary_grants set ended_at=greatest(clock_timestamp(),issued_at),end_kind='account_changed'
    where ended_at is null and (issuer_id=old.id or subject_id=old.id);
  return new;
end;
$$;
create trigger platform_staff_temp_account_guard
  after update of phone,roles,status,owner_id,deleted_at,delete_requested_at,admin_preview_until on users
  for each row when (old.phone is distinct from new.phone or old.roles is distinct from new.roles
    or old.status is distinct from new.status or old.owner_id is distinct from new.owner_id
    or old.deleted_at is distinct from new.deleted_at or old.delete_requested_at is distinct from new.delete_requested_at
    or old.admin_preview_until is distinct from new.admin_preview_until)
  execute function platform_staff_temp_account_change();
create function platform_staff_temp_scope_change() returns trigger language plpgsql as $$
begin
  update platform_staff_temporary_grants set ended_at=greatest(clock_timestamp(),issued_at),end_kind='scope_changed'
    where ended_at is null and scope_id=old.id;
  return new;
end;
$$;
create trigger platform_staff_temp_scope_guard
  after update of enabled,accounting_key,service_key,currency on external_expense_scopes
  for each row when (old.enabled is distinct from new.enabled or old.accounting_key is distinct from new.accounting_key
    or old.service_key is distinct from new.service_key or old.currency is distinct from new.currency)
  execute function platform_staff_temp_scope_change();
create function platform_staff_temp_issuer_grant_change() returns trigger language plpgsql as $$
begin
  if tg_op='UPDATE' and to_jsonb(old)=to_jsonb(new) then return new; end if;
  update platform_staff_temporary_grants set ended_at=greatest(clock_timestamp(),issued_at),end_kind='issuer_grant_changed'
    where ended_at is null and issuer_id=old.user_id and scope_id=old.scope_id;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger platform_staff_temp_read_grant_guard after update or delete on external_expense_read_grants
  for each row execute function platform_staff_temp_issuer_grant_change();
create trigger platform_staff_temp_alert_grant_guard after update or delete on external_expense_alert_grants
  for each row execute function platform_staff_temp_issuer_grant_change();
