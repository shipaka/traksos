import assert from 'node:assert/strict';
import test from 'node:test';
import type {Db,Queryable} from '../src/db/index.ts';
import {createManualInterventionOrderReviewAuthority as create,type ReviewOwnerConfig} from '../src/services/manualInterventionOrderReviewAuthority.ts';
import type {OrderReviewEvidenceRequest} from '../src/services/manualInterventionOrderReviewEvidence.ts';

const request:OrderReviewEvidenceRequest={actorId:'11111111-1111-4111-8111-111111111111',sessionHash:'a'.repeat(64),
  authorityEpoch:'epoch1',scope:{scopeId:'owner-global',fromMs:100,toMs:200}};
const config:ReviewOwnerConfig={sandboxInstance:false,adminPhones:['+79000000001']};
function fixture(allowed:unknown=true,driver:Db['driver']='pg'){
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={
    query:async<T>(sql:string,params?:unknown[])=>{calls.push({sql,params});return [] as T[];},
    one:async<T>(sql:string,params?:unknown[])=>{calls.push({sql,params});return {allowed} as T;}
  };
  const db:Db={...q,driver,tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {db,q,calls};
}
test('checks exact existing session and permanent protected admin before scope policy',async()=>{
  const {db,q,calls}=fixture();
  const a=create(db,()=>config,{allows:async(dbq,r)=>{assert.equal(dbq,q);assert.deepEqual(r,request);return true;}});
  assert.equal(await a.authorize(q,request),true);
  assert.deepEqual(calls[0]?.params,[request.sessionHash,request.actorId,config.adminPhones[0]]);
  for(const field of ['sessions','users','clock_timestamp()','deleted_at is null','admin_preview_until is null',"array['admin']","array['moderator']"])
    assert.ok(calls[0]?.sql.includes(field),field);
});
test('sandbox and missing, multiple or malformed allowlist entries fail before SQL',async()=>{
  for(const c of [{...config,sandboxInstance:true},{...config,adminPhones:[]},{...config,adminPhones:['+79000000001','+79000000002']},{...config,adminPhones:['bad']}]){
    const {db,q,calls}=fixture();
    assert.equal(await create(db,()=>c,{allows:async()=>true}).authorize(q,request),false);
    assert.equal(calls.length,0);
  }
});
test('invalid request and non-PG driver fail closed',async()=>{
  for(const r of [{...request,actorId:'invalid'},{...request,sessionHash:'bad'},{...request,authorityEpoch:''},{...request,scope:{...request.scope,toMs:100}}]){
    const {db,q,calls}=fixture();
    assert.equal(await create(db,()=>config,{allows:async()=>true}).authorize(q,r),false);
    assert.equal(calls.length,0);
  }
  const {db,q,calls}=fixture(true,'mini');
  assert.equal(await create(db,()=>config,{allows:async()=>true}).authorize(q,request),false);
  assert.equal(calls.length,0);
});
test('missing exact session or non-boolean DB result cannot reach scope policy',async()=>{
  for(const v of [false,null,1,'true']){
    const {db,q}=fixture(v);let calls=0;
    assert.equal(await create(db,()=>config,{allows:async()=>{calls++;return true;}}).authorize(q,request),false);
    assert.equal(calls,0);
  }
});
test('mandatory current scope policy denial and allowlist change suppress authority',async()=>{
  const {db,q}=fixture();
  assert.equal(await create(db,()=>config,{allows:async()=>false}).authorize(q,request),false);
  let live=config;
  const a=create(db,()=>live,{allows:async()=>{live={...config,adminPhones:['+79000000002']};return true;}});
  assert.equal(await a.authorize(q,request),false);
});
test('final check opens a fresh read-only snapshot and honors policy revocation',async()=>{
  const {db,q,calls}=fixture();let active=true;
  const a=create(db,()=>config,{allows:async()=>active});
  assert.equal(await a.authorize(q,request),true);active=false;
  assert.equal(await a.stillAuthorized(request),false);
  assert.equal(calls[1]?.sql,'set transaction isolation level repeatable read read only');
  assert.match(calls[2]!.sql,/statement_timeout/);
  assert.match(calls[3]!.sql,/from sessions/);
});
test('provider and transaction errors fail closed',async()=>{
  const {db,q}=fixture();
  assert.equal(await create(db,()=>config,{allows:async()=>{throw Error('private');}}).authorize(q,request),false);
  const broken={...db,tx:async()=>{throw Error('private');}};
  assert.equal(await create(broken,()=>config,{allows:async()=>true}).stillAuthorized(request),false);
});
