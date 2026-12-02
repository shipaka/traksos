import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuditOwnerSession,AuditWindow} from '../src/services/adminAuditSnapshot.ts';
import {createAdminAuditOwnerAuthority,type ProtectedAuditOwnerPolicy,type AuditOwnerAuthorityPorts} from '../src/services/adminAuditOwnerAuthority.ts';
const id:AuditOwnerSession={ownerId:'00000000-0000-4000-8000-000000000001',sessionHash:'a'.repeat(64)};
const window:AuditWindow={fromMs:100,toMs:200,policy:{revision:'p1',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const policy:ProtectedAuditOwnerPolicy={enabled:true,sandbox:false,ownerId:id.ownerId,adminPhones:['+79000000001'],moderatorPhones:[],epoch:'e1',window};
function fixture(){
  let current:ProtectedAuditOwnerPolicy|null=structuredClone(policy),row:{id:string;now_ms:string}|null={id:id.ownerId,now_ms:'200'},broken=false;
  const calls:Array<{sql:string;params?:unknown[]}>=[];let evidenceCalls=0;
  const q:Queryable={async query<T>(sql:string,params?:unknown[]):Promise<T[]>{calls.push({sql,params});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{calls.push({sql,params});if(broken)throw Error('private database error');return row as T|null;}};
  const db:Db={...q,driver:'pg',tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  const ports:AuditOwnerAuthorityPorts={readPolicy:async()=>current,verifyEvidence:async()=>{evidenceCalls++;return 'complete';}};
  return {db,q,ports,calls,a:createAdminAuditOwnerAuthority(db,ports),setPolicy:(p:ProtectedAuditOwnerPolicy|null)=>{current=p;},
    setRow:(r:typeof row)=>{row=r;},breakDb:()=>{broken=true;},evidenceCalls:()=>evidenceCalls};
}
test('permanent owner and exact live session selected through canonical tables',async()=>{
  const f=fixture(),cap=await f.a.resolve(id);assert.ok(cap);
  assert.equal(cap.scope.policyRevision,'p1');assert.equal(cap.scope.fromMs,100);assert.equal(cap.scope.toMs,200);
  assert.match(cap.scope.authorityEpoch,/^[0-9a-f]{64}$/);
  const c=f.calls.find(c=>c.sql.includes('from sessions'))!;
  assert.deepEqual(c.params,[id.sessionHash,id.ownerId,policy.adminPhones[0]]);
  for(const clause of ['s.expires_at>clock_timestamp()','u.status=\'active\'','u.admin_preview_until is null',"'admin'=any(u.roles)","not ('moderator'=any(u.roles))"])
    assert.ok(c.sql.includes(clause));
  assert.equal(await cap.authority.authorize(f.q,id,window),true);
  assert.deepEqual(await cap.authority.selectClosedWindow(f.q,id),window);
  assert.equal(await f.a.stillAuthorized(cap.scope),true);
});
test('disabled, sandbox, mismatched owner and invalid allowlist fail before DB owner lookup',async()=>{
  for(const p of [null,{...policy,enabled:false},{...policy,sandbox:true},{...policy,ownerId:'other'},
    {...policy,adminPhones:[]},{...policy,adminPhones:['+79000000001','+79000000002']},
    {...policy,moderatorPhones:policy.adminPhones},{...policy,epoch:''}]){
    const f=fixture();f.setPolicy(p);assert.equal(await f.a.resolve(id),null);
    assert.ok(!f.calls.some(c=>c.sql.includes('from sessions')));
  }
});
test('missing session, wrong owner row, future window and DB failure are unavailable',async()=>{
  const f=fixture();
  for(const row of [null,{id:'different',now_ms:'200'},{id:id.ownerId,now_ms:'199'},{id:id.ownerId,now_ms:'bad'}]){
    f.setRow(row);assert.equal(await f.a.resolve(id),null);
  }
  f.setRow({id:id.ownerId,now_ms:'200'});f.breakDb();assert.equal(await f.a.resolve(id),null);
});
test('revocation and restoration with new durable epoch do not revive old scope',async()=>{
  const f=fixture(),cap=(await f.a.resolve(id))!;
  f.setRow(null);assert.equal(await f.a.stillAuthorized(cap.scope),false);
  assert.equal(await cap.authority.authorize(f.q,id),false);
  f.setRow({id:id.ownerId,now_ms:'200'});f.setPolicy({...policy,epoch:'e2'});
  assert.equal(await f.a.stillAuthorized(cap.scope),false);
  assert.equal(await cap.authority.selectClosedWindow(f.q,id),null);
  assert.ok(await f.a.resolve(id));
});
test('threshold or window changes invalidate old scope even if revision reused',async()=>{
  const f=fixture(),cap=(await f.a.resolve(id))!;
  const changed=structuredClone(policy);changed.window.policy.thresholds.role_change.critical=3;f.setPolicy(changed);
  assert.equal(await f.a.stillAuthorized(cap.scope),false);
  assert.equal(await cap.authority.authorize(f.q,id,window),false);
  f.setPolicy(policy);assert.equal(await cap.authority.authorize(f.q,id,changed.window),false);
  f.setPolicy({...policy,window:{...window,fromMs:0,toMs:100}});
  assert.equal(await f.a.stillAuthorized(cap.scope),false);
});
test('independent evidence verifier is required and never called after ACL loss',async()=>{
  const f=fixture(),cap=(await f.a.resolve(id))!;
  assert.equal(await cap.authority.verifyEvidence(f.q,window,[]),'complete');assert.equal(f.evidenceCalls(),1);
  f.ports.verifyEvidence=async()=>{throw Error('private evidence');};
  assert.equal(await cap.authority.verifyEvidence(f.q,window,[]),'unavailable');
  f.setRow(null);f.ports.verifyEvidence=async()=>{assert.fail('must not inspect evidence');};
  assert.equal(await cap.authority.verifyEvidence(f.q,window,[]),'unavailable');
});
test('unsupported driver and malformed bearer hash fail before SQL',async()=>{
  const f=fixture();assert.equal(await createAdminAuditOwnerAuthority({...f.db,driver:'mini'},f.ports).resolve(id),null);
  assert.equal(await f.a.resolve({...id,sessionHash:'bad'}),null);assert.equal(f.calls.length,0);
});
