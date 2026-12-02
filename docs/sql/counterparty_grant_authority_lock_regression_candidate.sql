-- AB regression candidate; disposable PostgreSQL only.
-- Prerequisite: Z and AB candidate SQL installed with isolated test roles.
-- Run as isolated migration/test admin; fixture and changes rolled back.
begin;
insert into public.counterparty_grant_approval_authorities
 (deployment,scope_id,action,authority_id,key_fingerprint,authority_epoch,enabled,valid_from,valid_until)
values ('ab-regression','00000000-0000-4000-8000-000000000001','issue','test-owner',repeat('a',64),1,false,
 transaction_timestamp()-interval '1 minute',transaction_timestamp()+interval '10 minutes');
update public.counterparty_grant_approval_authorities set enabled=true,authority_epoch=2
 where deployment='ab-regression';
set local role traksos_finance_runtime;
do $$
declare
  s uuid:='00000000-0000-4000-8000-000000000001';
  issued timestamptz:=transaction_timestamp()-interval '1 second';
  expires timestamptz:=transaction_timestamp()+interval '30 seconds';
  n integer;
begin
  if has_any_column_privilege(current_user,'public.counterparty_grant_approval_authorities','SELECT,INSERT,UPDATE,REFERENCES')
     or has_table_privilege(current_user,'public.counterparty_grant_approval_authorities','DELETE,TRUNCATE,TRIGGER') then
    raise exception 'runtime has direct authority table privileges';
  end if;
  begin
    perform 1 from public.counterparty_grant_approval_authorities;
    raise exception 'unexpected direct SELECT';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.counterparty_grant_approval_authorities set enabled=false where deployment='ab-regression';
    raise exception 'unexpected direct UPDATE';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from traksos_finance_guard.lock_invoice_approval_authority(
    'ab-regression',s,'issue','test-owner',repeat('a',64),2,issued,expires);
  if n<>1 then raise exception 'expected exact active authority'; end if;
  if exists(select 1 from traksos_finance_guard.lock_invoice_approval_authority(
      'ab-regression',s,'issue','test-owner',repeat('a',64),1,issued,expires))
     or exists(select 1 from traksos_finance_guard.lock_invoice_approval_authority(
      'ab-regression',s,'revoke','test-owner',repeat('a',64),2,issued,expires))
     or exists(select 1 from traksos_finance_guard.lock_invoice_approval_authority(
      'ab-regression',s,'issue','test-owner',repeat('b',64),2,issued,expires))
     or exists(select 1 from traksos_finance_guard.lock_invoice_approval_authority(
      'ab-regression',s,'issue','test-owner',repeat('a',64),2,issued,transaction_timestamp()))
     or exists(select 1 from traksos_finance_guard.lock_invoice_approval_authority(
      'ab-regression',s,'issue','test-owner',repeat('a',64),2,expires,expires+interval '1 second')) then
    raise exception 'unexpected stale, foreign or invalid authority';
  end if;
end $$;
reset role;
update public.counterparty_grant_approval_authorities set enabled=false,authority_epoch=3 where deployment='ab-regression';
set local role traksos_finance_runtime;
do $$
begin
  if exists(select 1 from traksos_finance_guard.lock_invoice_approval_authority(
    'ab-regression','00000000-0000-4000-8000-000000000001','issue','test-owner',
    repeat('a',64),3,transaction_timestamp()-interval '1 second',transaction_timestamp()+interval '30 seconds')) then
    raise exception 'disabled policy accepted';
  end if;
end $$;
reset role;
rollback;
-- Separate multi-connection tests still required: lock wait crossing expiry,
-- concurrent revocation and rollback, unauthorized login membership and restore.
