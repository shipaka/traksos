import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {incidentBatchCapabilityBinding,readIncidentBatchCapability} from '../src/services/incidentBatchCapability.ts';
import {decodeIncidentBatchCapability} from '../../web/src/screens/adminOwnerIncidentBatchCapability.ts';
const actorId='11111111-1111-1111-1111-111111111111',sessionHash='a'.repeat(64),i={actorId,sessionHash},g={...i,epoch:'e1'};
const account={id:actorId,status:'active',owner_id:null,roles:['admin']};
function fixture(primary=true){
  let reads=0;
  const q={query:async()=>[],one:async(sql:string)=>sql.includes('pg_is_in_recovery')?{primary}:{id:actorId}} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{reads++;return fn(q);}} as unknown as Db;
  const p={enabled:true,permanentOwnerId:actorId,authenticateSession:async()=>account,
    reserveCapability:async()=>true,currentGrant:async()=>g,authorizeEpochLocked:async()=>true};
  return {db,p,reads:()=>reads};
}
test('bindings are separated by session, epoch and mode',()=>{
  const run=incidentBatchCapabilityBinding(g,'run');
  assert.match(run!,/^[a-f0-9]{64}$/);
  assert.notEqual(run,incidentBatchCapabilityBinding(g,'receipt'));
  assert.notEqual(run,incidentBatchCapabilityBinding({...g,epoch:'e2'},'run'));
  assert.notEqual(run,incidentBatchCapabilityBinding({...g,sessionHash:'b'.repeat(64)},'run'));
});
test('receipt-only permission remains independent',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),p={...f.p,currentGrant:async(_i:typeof i,mode:string)=>mode==='receipt'?g:null};
  assert.deepEqual(await readIncidentBatchCapability(f.db,p,i),{status:'available',actorId,runBinding:null,receiptBinding:incidentBatchCapabilityBinding(g,'receipt')});
});
test('disabled, admission denied, replica or invalid owner fails closed',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  for(const p of [undefined,{...f.p,enabled:false},{...f.p,reserveCapability:async()=>false},{...f.p,permanentOwnerId:'bad'}])
    assert.deepEqual(await readIncidentBatchCapability(f.db,p,i),{status:'unavailable'});
  assert.equal(f.reads(),0);
  const replica=fixture(false);
  assert.deepEqual(await readIncidentBatchCapability(replica.db,replica.p,i),{status:'unavailable'});
});
test('locked denial or changed epoch after observation cannot upgrade grant',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await readIncidentBatchCapability(f.db,{...f.p,authorizeEpochLocked:async()=>false},i),{status:'unavailable'});
  let n=0;
  const p={...f.p,currentGrant:async()=>({...g,epoch:++n<=2?'e1':'e2'})};
  assert.deepEqual(await readIncidentBatchCapability(f.db,p,i),{status:'unavailable'});
});
test('client decoder accepts only exact actor and closed bindings',()=>{
  const response={status:'available',actorId,runBinding:incidentBatchCapabilityBinding(g,'run'),receiptBinding:null};
  assert.deepEqual(decodeIncidentBatchCapability(response,actorId),{actorId,runBinding:response.runBinding,receiptBinding:null});
  for(const v of [{...response,sessionHash},{...response,runBinding:null},{...response,actorId:'wrong'},{...response,receiptBinding:'bad'},null])
    assert.equal(decodeIncidentBatchCapability(v,actorId),null);
});
