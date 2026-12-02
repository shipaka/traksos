import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { projectCompleteContactHistory, OrderContactReadGate, type ContactReadAuthority } from '../src/services/orderContactReadGate.ts';
import type { OrderContactEvent } from '../src/services/orderContactLifecycle.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={orderId:id(1),clientId:id(2),vehicleId:id(3),scopeEpoch:'epoch-1'};
const actor={userId:id(4),sessionHash:'a'.repeat(64)};
const first:OrderContactEvent={order_id:scope.orderId,client_id:scope.clientId,vehicle_id:scope.vehicleId,
  scope_epoch:scope.scopeEpoch,assignment_id:id(5),request_id:id(6),contact_id:id(7),actor_id:scope.clientId,
  role:'driver',action:'propose',revision:1,expires_ms:'2000',at_ms:'800'};
const accepted:OrderContactEvent={...first,request_id:id(8),actor_id:first.contact_id,action:'accept',revision:2,at_ms:'900'};
const revoked:OrderContactEvent={...accepted,request_id:id(9),action:'revoke',revision:3,at_ms:'950'};
const history=[first,accepted];
test('complete history projects current consent and terminal revocation',()=>{
  assert.equal(projectCompleteContactHistory(scope,[accepted,first],1000)?.[0].state,'accepted');
  assert.equal(projectCompleteContactHistory(scope,[...history,revoked],1000)?.[0].state,'revoked');
});
test('missing proposal, wrong actor, epoch changes and broken sequences fail closed',()=>{
  for(const rows of [[accepted],[first,{...accepted,actor_id:actor.userId}],
    [first,{...accepted,scope_epoch:'epoch-2'}],[first,revoked],[...history,{...revoked,request_id:first.request_id}],
    [first,{...accepted,at_ms:'799'}],[first,{...accepted,expires_ms:'1999'}]])
    assert.equal(projectCompleteContactHistory(scope,rows,1000),null);
});
test('old epoch is ignored but cannot be spliced into current assignment',()=>{
  const old=history.map(e=>({...e,scope_epoch:'old'}));
  assert.deepEqual(projectCompleteContactHistory(scope,old,1000),[]);
  assert.equal(projectCompleteContactHistory(scope,[old[0],accepted],1000),null);
});
test('multiple unresolved slots and excessive history do not yield a partial result',()=>{
  assert.equal(projectCompleteContactHistory(scope,[...history,{...first,assignment_id:id(10),request_id:id(11)}],1000),null);
  assert.equal(projectCompleteContactHistory(scope,Array.from({length:301},()=>first),1000),null);
});
function fixture(rows:OrderContactEvent[]=history){
  let reads=0, proofs=0, denyFinal=false, wrongScope=false, expiresAtEnd=false;
  const q={
    async query(sql:string,params:unknown[]){
      if(sql.includes('pg_advisory_xact_lock'))return [];
      reads++;
      assert.deepEqual(params,[scope.orderId,301]);
      return rows;
    },
    async one(sql:string){
      assert.match(sql,/clock_timestamp/);
      return {ms:expiresAtEnd&&proofs===2?'2000':'1000'};
    },
  } as unknown as Queryable;
  const db={driver:'pg',tx:async (fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const authority:ContactReadAuthority={async authorize(_q,a,orderId,purpose,checkedAt){
    proofs++;
    return {actorId:a.userId,allowed:orderId===scope.orderId&&purpose==='arrival'&&(!denyFinal||proofs!==2),
      authority:{...scope,scopeEpoch:wrongScope&&proofs===2?'new':scope.scopeEpoch,
        current:true,complete:true,activeOrder:true,checkedAt,eligible:[{contactId:first.contact_id,role:'driver'}]}};
  }};
  return {gate:new OrderContactReadGate(db,authority),reads:()=>reads,
    denyFinal:()=>{denyFinal=true;},wrongScope:()=>{wrongScope=true;},expire:()=>{expiresAtEnd=true;}};
}
test('read gate uses authorized complete scope and exact purpose only',async()=>{
  const f=fixture();
  const intent=await f.gate.resolve(actor,scope.orderId,'arrival');
  assert.equal(intent?.recipientId,first.contact_id);
  assert.equal(intent?.revision,2);
  assert.equal(await f.gate.resolve(actor,scope.orderId,'technical'),null);
  assert.equal(f.reads(),1);
});
test('final permission or epoch change and expiry during read suppress intent',async()=>{
  for(const change of ['denyFinal','wrongScope','expire'] as const){
    const f=fixture();f[change]();
    assert.equal(await f.gate.resolve(actor,scope.orderId,'arrival'),null);
  }
});
test('revoked or excessive history and invalid caller never produce an intent',async()=>{
  assert.equal(await fixture([...history,revoked]).gate.resolve(actor,scope.orderId,'arrival'),null);
  assert.equal(await fixture(Array.from({length:301},()=>first)).gate.resolve(actor,scope.orderId,'arrival'),null);
  const f=fixture();
  assert.equal(await f.gate.resolve({...actor,sessionHash:'bad'},scope.orderId,'arrival'),null);
  assert.equal(f.reads(),0);
});
