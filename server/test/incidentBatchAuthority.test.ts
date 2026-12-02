import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {createIncidentBatchAuthority,type IncidentBatchAuthorityPolicy} from '../src/services/incidentBatchAuthority.ts';
const actorId='11111111-1111-1111-1111-111111111111',deploymentId='22222222-2222-2222-2222-222222222222';
const epoch='33333333-3333-3333-3333-333333333333',next='44444444-4444-4444-4444-444444444444';
const i={actorId,sessionHash:'a'.repeat(64)},g={...i,epoch};
const p:IncidentBatchAuthorityPolicy={enabled:true,permanentOwnerId:actorId,deploymentId};
const key=createHash('sha256').update(JSON.stringify(['incident-batch-authority-scope-v1',deploymentId,actorId,i.sessionHash])).digest('hex');
type Mode='run'|'receipt';
function fixture(){
  let primary=true,active=true,txs=0,modeGrant:Record<Mode,string|null>={run:epoch,receipt:next};
  let corrupt=false,fail=false;
  const q={query:async(sql:string,v:unknown[]=[])=>{
    if(!sql.includes('read_authority_locked'))return [];
    if(fail)throw Error('missing authority schema');
    assert.deepEqual(v.slice(0,3),[deploymentId,actorId,key]);
    const m=v[3] as Mode,grant=modeGrant[m];
    return grant?[{epoch:grant,owner_id:actorId,deployment_id:deploymentId,session_key:corrupt?'bad':key,mode:m,active:true}]:[];
  },one:async(sql:string)=>sql.includes('pg_is_in_recovery')?{primary}:
    active?{id:actorId,status:'active',roles:['admin'],owner_id:null}:null} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{txs++;return fn(q);}} as unknown as Db;
  return {db,q,txs:()=>txs,replica:()=>{primary=false;},logout:()=>{active=false;},corrupt:()=>{corrupt=true;},
    fail:()=>{fail=true;},set:(m:Mode,e:string|null)=>{modeGrant[m]=e;}};
}
test('default-off, invalid scope and mini rejected',()=>{
  const f=fixture();
  assert.equal(createIncidentBatchAuthority(f.db,undefined),null);
  assert.equal(createIncidentBatchAuthority(f.db,{...p,enabled:false}),null);
  assert.equal(createIncidentBatchAuthority(f.db,{...p,deploymentId:'bad'}),null);
  assert.equal(createIncidentBatchAuthority({...f.db,driver:'mini'},p),null);
});
test('independent modes read exact session-bound generations',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentBatchAuthority(f.db,p)!;
  assert.deepEqual(await a.currentGrant(i,'run'),g);
  assert.deepEqual(await a.currentGrant(i,'receipt'),{...i,epoch:next});
  assert.equal(await a.authorizeEpochLocked(f.q,g,'receipt'),false);
  assert.equal(await a.authorizeEpochLocked(f.q,g,'run'),true);
});
test('locked read uses outer transaction without nested transaction',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentBatchAuthority(f.db,p)!;
  assert.equal(await a.authorizeJournalLocked(f.q,g,'dispatch'),true);
  assert.equal(await a.authorizeEvidenceLocked(f.q,g,'write'),true);
  assert.equal(f.txs(),0);
});
test('old epoch denied after replacement or revocation; no role fallback',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentBatchAuthority(f.db,p)!;
  f.set('run',next);assert.equal(await a.authorizeEpochLocked(f.q,g,'run'),false);
  f.set('run',null);assert.equal(await a.currentGrant(i,'run'),null);
  assert.equal(await a.authorizeAdmissionLocked(f.q,i,'run'),false);
  assert.equal(await a.authorizeAdmissionLocked(f.q,i,'receipt'),true);
});
test('capability admission can use either mode, never generic admin alone',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentBatchAuthority(f.db,p)!;
  f.set('run',null);assert.equal(await a.authorizeAdmissionLocked(f.q,i,'capability'),true);
  f.set('receipt',null);assert.equal(await a.authorizeAdmissionLocked(f.q,i,'capability'),false);
});
test('foreign identity and malformed session do not open transaction',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentBatchAuthority(f.db,p)!;
  assert.equal(await a.currentGrant({...i,actorId:next},'run'),null);
  assert.equal(await a.authenticateSession('bad'),null);assert.equal(f.txs(),0);
});
test('replica, logout, corrupt returned scope or missing function fails closed',async()=>{
  if(config.sandboxInstance)return;
  for(const kind of ['replica','logout','corrupt','fail'] as const){
    const f=fixture(),a=createIncidentBatchAuthority(f.db,p)!;f[kind]();
    assert.equal(await a.currentGrant(i,'run'),null);
  }
});
test('configuration copied; later deployment mutation cannot alter scope',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),policy={...p},a=createIncidentBatchAuthority(f.db,policy)!;
  policy.deploymentId=next;
  assert.deepEqual(await a.currentGrant(i,'run'),g);
  f.logout();assert.equal(await a.authenticateSession(i.sessionHash),null);
});
