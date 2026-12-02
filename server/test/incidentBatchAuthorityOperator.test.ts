import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {createIncidentAuthorityOperator,type IncidentAuthorityOperatorPolicy,type IssueAuthority} from '../src/ops/incidentBatchAuthorityOperator.ts';
const deploymentId='11111111-1111-1111-1111-111111111111',ownerId='22222222-2222-2222-2222-222222222222';
const epoch='33333333-3333-3333-3333-333333333333',previous='44444444-4444-4444-4444-444444444444';
const p:IncidentAuthorityOperatorPolicy={enabled:true,database:'traksos',operatorLogin:'incident_operator',operatorOid:'10001',deploymentId,ownerId};
const issue:IssueAuthority={sessionHash:'a'.repeat(64),mode:'run',epoch,expectedEpoch:previous,ttlSeconds:600};
function fixture(){
  let txs=0,pins=0,calls:unknown[][]=[],primary=true,effective=p.operatorLogin,login=p.operatorLogin;
  let ack:unknown[]=[{status:'issued',epoch}],throwCommit=false,losePin=false,dbOid=p.operatorOid;
  const q={one:async()=>({database:p.database,login,effective:losePin&&++pins>1?'other':effective,oid:dbOid,primary,isolation:'read committed'}),
    query:async(sql:string,v:unknown[]=[])=>{if(sql.includes('incident_batch_control.')){calls.push([sql,...v]);return ack;}return [];}} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{txs++;const r=await fn(q);if(throwCommit)throw Error('commit lost');return r;}} as unknown as Db;
  return {db,txs:()=>txs,calls:()=>calls,replica:()=>{primary=false;},switchRole:()=>{effective='other';},
    wrongLogin:()=>{login='other';},wrongOid:()=>{dbOid='10002';},ack:(r:unknown[])=>{ack=r;},losePin:()=>{losePin=true;},commitLost:()=>{throwCommit=true;}};
}
test('default-off and malformed policy or command never dispatch',async()=>{
  const f=fixture();assert.equal(createIncidentAuthorityOperator(f.db,undefined),null);
  assert.equal(createIncidentAuthorityOperator(f.db,{...p,operatorOid:'0'}),null);
  if(config.sandboxInstance)return;
  const a=createIncidentAuthorityOperator(f.db,p)!;
  for(const v of [{...issue,ttlSeconds:59},{...issue,ttlSeconds:86401},{...issue,expectedEpoch:epoch},{...issue,sessionHash:'bad'}])
    assert.deepEqual(await a.issue(v),{status:'denied'});
  assert.equal(f.txs(),0);
});
test('exact issue command binds expected generation and TTL',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentAuthorityOperator(f.db,p)!;
  assert.deepEqual(await a.issue(issue),{status:'issued',epoch});
  assert.match(String(f.calls()[0]![0]),/issue_authority/);
  assert.deepEqual(f.calls()[0]!.slice(1),[deploymentId,ownerId,issue.sessionHash,'run',epoch,previous,600]);
});
test('wrong login, role, OID or replica denies before writer',async()=>{
  if(config.sandboxInstance)return;
  for(const kind of ['replica','switchRole','wrongLogin','wrongOid'] as const){
    const f=fixture();f[kind]();assert.deepEqual(await createIncidentAuthorityOperator(f.db,p)!.issue(issue),{status:'denied'});
    assert.equal(f.calls().length,0);
  }
});
test('empty result including CAS conflict is denial',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();f.ack([]);
  assert.deepEqual(await createIncidentAuthorityOperator(f.db,p)!.issue(issue),{status:'denied'});
});
test('revocation calls only scoped revoke function, including idempotent readback',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentAuthorityOperator(f.db,p)!;
  for(const status of ['revoked','already_revoked']){
    f.ack([{status,epoch}]);assert.deepEqual(await a.revoke(issue),{status,epoch});
  }
  assert.equal(f.calls().length,2);
  assert.match(String(f.calls()[0]![0]),/revoke_authority/);
  assert.deepEqual(f.calls()[0]!.slice(1),[deploymentId,ownerId,issue.sessionHash,'run',epoch]);
});
test('wrong ack, duplicate ack, role loss and unknown commit are uncertain without retry',async()=>{
  if(config.sandboxInstance)return;
  for(const kind of ['wrong','duplicate','losePin','commitLost'] as const){
    const f=fixture();
    if(kind==='wrong')f.ack([{status:'issued',epoch:previous}]);
    else if(kind==='duplicate')f.ack([{status:'issued',epoch},{status:'issued',epoch}]);
    else f[kind]();
    assert.deepEqual(await createIncidentAuthorityOperator(f.db,p)!.issue(issue),{status:'uncertain'});
    assert.equal(f.calls().length,1);
  }
});
test('factory captures immutable operator scope',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),policy={...p},a=createIncidentAuthorityOperator(f.db,policy)!;
  policy.ownerId=previous;assert.deepEqual(await a.issue(issue),{status:'issued',epoch});
  assert.equal(f.calls()[0]![2],ownerId);
});
