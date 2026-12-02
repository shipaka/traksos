import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../../docs/sql/admin_audit_publication.sql',import.meta.url),'utf8');
const body=(name:string)=>{
  const start=sql.indexOf('create function public.'+name+'(');
  assert.ok(start>=0);
  const begin=sql.indexOf('as $$',start),end=sql.indexOf('$$;',begin);
  assert.ok(begin>=0&&end>begin);return sql.slice(begin,end);
};
test('candidate has unique declarations, balanced dollar quotes and one transaction',()=>{
  assert.equal((sql.match(/^create function public\./gm)||[]).length,5);
  assert.equal((sql.match(/as \$\$$/gm)||[]).length,5);
  assert.equal((sql.match(/^\$\$;$/gm)||[]).length,5);
  assert.equal((sql.match(/^commit;$/gm)||[]).length,1);
});
test('approval is immutable per generation except one-way revocation',()=>{
  assert.ok(sql.includes('primary key (deployment,expected_generation)'));
  const guard=body('admin_audit_publication_approval_guard');
  for(const x of ["TG_OP='DELETE'",'old.revoked or not new.revoked',"(to_jsonb(old)-'revoked') is distinct from (to_jsonb(new)-'revoked')"])
    assert.ok(guard.includes(x),x);
  assert.ok(sql.includes('before truncate on public.admin_audit_publication_approval'));
  assert.ok(body('admin_audit_register_publication').includes('on conflict (deployment,expected_generation) do nothing'));
});
test('registration and revocation reject publisher as approver and bind authenticated identity',()=>{
  for(const fn of ['admin_audit_register_publication','admin_audit_revoke_publication']){
    const b=body(fn);
    for(const x of ['b.login_name=session_user or b.login_oid=v_approver','b.login_name=session_user and b.login_oid=v_approver',
      'b.deployment=p_deployment and b.owner_id=p_owner and b.enabled'])assert.ok(b.includes(x),x);
  }
  const b=body('admin_audit_revoke_publication');
  assert.ok(b.includes('set revoked=true'));assert.ok(!b.includes('update public.admin_audit_control'));
});
test('disabled publication locks independent exact approval before update',()=>{
  const b=body('admin_audit_publish_disabled');
  for(const x of ['a.publisher_name=session_user','a.approver_name<>session_user','a.approver_oid<>a.publisher_oid',
    'ab.enabled and not a.revoked','a.window=p_window and a.attestation=p_attestation and a.expires_ms=p_expires',
    'a.expected_generation=p_expected','for share of a,ab','and not c.enabled and c.key_id=p_key'])
    assert.ok(b.includes(x),x);
  assert.ok(b.indexOf('for share of a,ab')<b.indexOf('update public.admin_audit_control'));
  assert.ok(b.indexOf('for share of a,ab')<b.indexOf('v_now:='));
});
test('current-state reconciliation also requires exact current independent unrevoked approval',()=>{
  const b=body('admin_audit_publication_current');
  for(const x of ['a.expected_generation=p_generation-1','ab.enabled and not a.revoked',
    'a.window=p_window and a.attestation=p_attestation','a.expires_ms=p_expires'])assert.ok(b.includes(x),x);
  assert.ok(!b.includes('update public.'));
});
