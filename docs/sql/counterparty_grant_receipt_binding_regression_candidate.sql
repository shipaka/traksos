-- AC regression candidate: dedicated disposable DB only, after AC.
-- Run with migration-admin privilege; fixture mutations roll back.
begin;
do $$
declare
  a uuid:='00000000-0000-4000-8000-000000000001';
  p uuid:='00000000-0000-4000-8000-000000000002';
  o uuid:='00000000-0000-4000-8000-000000000003';
  s uuid:='00000000-0000-4000-8000-000000000004';
  v uuid:='00000000-0000-4000-8000-000000000005';
  v2 uuid:='00000000-0000-4000-8000-000000000006';
  h text:=repeat('a',64);
  snap text:=repeat('b',64);
  expiry timestamptz:=date_trunc('milliseconds',clock_timestamp())+interval '5 minutes';
  issued timestamptz:=clock_timestamp()-interval '1 second';
  decision_expiry timestamptz:=clock_timestamp()+interval '30 seconds';
  dg text;
begin
  if traksos_finance_guard.invoice_grant_digest(a,h,p,o,s,snap,0,'issue','2026-12-01T10:10:00.000Z',v)
    is distinct from '26567fb7d8397ae1c1cb730fdd88e8827fa0246e94f18ee2d35b92ed19a1d591'
     or traksos_finance_guard.invoice_grant_digest(a,h,p,o,s,snap,1,'revoke',null,v2)
    is distinct from '0d85553e2be90024818ab314d1ec4f8011cae5b6f462731552da209d6c540274' then
    raise exception 'Node/PostgreSQL command digest mismatch';
  end if;
  begin
    insert into public.counterparty_invoice_review_grants
      (actor_id,session_hash,payment_id,order_id,scope_id,snapshot_sha256,active,expires_at,approval_id,epoch)
    values(a,h,p,o,s,snap,true,expiry,v,1);
    raise exception 'unexpected grant success without receipt';
  exception when raise_exception then
    if sqlerrm<>'matching grant receipt required' then raise; end if;
  end;
  dg:=traksos_finance_guard.invoice_grant_digest(a,h,p,o,s,snap,0,'issue',expiry,v);
  insert into public.counterparty_grant_approval_consumptions
    (approval_id,deployment,authority_id,key_fingerprint,authority_epoch,scope_id,action,command_digest,issued_at,expires_at)
  values(v,'ac-regression','test-owner',h,1,s,'issue',dg,issued,decision_expiry);
  begin
    insert into public.counterparty_invoice_review_grants
      (actor_id,session_hash,payment_id,order_id,scope_id,snapshot_sha256,active,expires_at,approval_id,epoch)
    values(a,h,p,o,s,repeat('c',64),true,expiry,v,1);
    raise exception 'unexpected wrong snapshot success';
  exception when raise_exception then
    if sqlerrm<>'matching current grant receipt required' then raise; end if;
  end;
  insert into public.counterparty_invoice_review_grants
    (actor_id,session_hash,payment_id,order_id,scope_id,snapshot_sha256,active,expires_at,approval_id,epoch)
  values(a,h,p,o,s,snap,true,expiry,v,1);
  begin
    update public.counterparty_invoice_review_grants set active=false,expires_at=null,epoch=2,approval_id=v2
    where actor_id=a and session_hash=h and payment_id=p;
    raise exception 'unexpected revoke without receipt';
  exception when raise_exception then
    if sqlerrm<>'matching grant receipt required' then raise; end if;
  end;
  dg:=traksos_finance_guard.invoice_grant_digest(a,h,p,o,s,snap,1,'revoke',null,v2);
  insert into public.counterparty_grant_approval_consumptions
    (approval_id,deployment,authority_id,key_fingerprint,authority_epoch,scope_id,action,command_digest,issued_at,expires_at)
  values(v2,'ac-regression','test-owner',h,1,s,'revoke',dg,issued,decision_expiry);
  update public.counterparty_invoice_review_grants set active=false,expires_at=null,epoch=2,approval_id=v2
    where actor_id=a and session_hash=h and payment_id=p;
  if not exists(select 1 from public.counterparty_invoice_review_grants
    where actor_id=a and session_hash=h and payment_id=p and epoch=2 and not active and expires_at is null) then
    raise exception 'missing revoked tombstone';
  end if;
  begin
    truncate public.counterparty_invoice_review_grants;
    raise exception 'unexpected truncate';
  exception when raise_exception then
    if sqlerrm<>'grant tombstone truncation prohibited' then raise; end if;
  end;
end $$;
rollback;
-- Additional committed-fixture and concurrent tests required for old xact,
-- lock waits/expiry, approval rollback, privilege bypass and restore.
