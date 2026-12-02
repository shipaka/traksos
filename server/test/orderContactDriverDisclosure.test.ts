import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {OrderContactEvent,OrderContactCommand,ContactLifecycleAuthority} from '../src/services/orderContactLifecycle.ts';
import type {DriverContactView} from '../src/services/orderContactDriverView.ts';
import {createOrderContactDriverDisclosure} from '../src/services/orderContactDriverDisclosure.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={orderId:id(1),clientId:id(2),vehicleId:id(3),scopeEpoch:'g1'};
const owner={userId:scope.clientId,sessionHash:'a'.repeat(64)},driver={userId:id(4),sessionHash:'b'.repeat(64)};
const base={orderId:scope.orderId,scopeEpoch:scope.scopeEpoch,assignmentId:id(5),contactId:driver.userId,role:'driver' as const};
const propose={...base,action:'propose' as const,expectedRevision:0 as const,requestId:id(6),expiresAt:2000};
const accept={...base,action:'accept' as const,expectedRevision:1 as const,requestId:id(7)};
const revoke={...base,action:'revoke' as const,expectedRevision:2 as const,requestId:id(8)};
const p:OrderContactEvent={order_id:scope.orderId,client_id:scope.clientId,vehicle_id:scope.vehicleId,scope_epoch:'g1',
 assignment_id:id(5),request_id:id(6),contact_id:driver.userId,actor_id:owner.userId,role:'driver',action:'propose',
 revision:1,expires_ms:'2000',at_ms:'800'};
const a:OrderContactEvent={...p,action:'accept',revision:2,request_id:id(7),actor_id:driver.userId,at_ms:'900'};
const r:OrderContactEvent={...a,action:'revoke',revision:3,request_id:id(8),at_ms:'950'};
const empty:DriverContactView={orderId:scope.orderId,scopeEpoch:'g1',contactId:driver.userId,viewer:'owner',
 state:'empty',assignmentId:null,revision:0,expiresAt:null,canPropose:true,canAccept:false,canRevoke:false};
const receipt=(c:OrderContactCommand)=>({kind:'receipt' as const,command:c,
 ack:{assignmentId:c.assignmentId,requestId:c.requestId,recordedAction:c.action,recordedRevision:c.expectedRevision+1}});
function fixture(rows:OrderContactEvent[]=[p,a,r]){
  let gate=true,denyFinal=false,change=false,proofs=0,reads=0,view:DriverContactView|null=empty;
  const q={async query(sql:string,params:unknown[]){
    if(sql.includes('pg_advisory_xact_lock')){assert.deepEqual(params,['order-contact:'+scope.orderId]);return [];}
    reads++;assert.deepEqual(params,[scope.orderId,301]);return rows;
  },async one(){return {ms:'1000'};}} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const lifecycle:ContactLifecycleAuthority={async authorize(_q,actor){
    proofs++;if(denyFinal&&proofs===2)return null;
    return {actorId:actor.userId,allowed:true,scope:{...scope,scopeEpoch:change&&proofs===2?'g2':'g1'}};
  }};
  const disclose=createOrderContactDriverDisclosure(db,{lifecycle,view:{async read(){return view;}},
    async verifiedDeployment(){return gate;}});
  return {disclose,reads:()=>reads,disable:()=>{gate=false;},denyFinal:()=>{denyFinal=true;},
    change:()=>{change=true;},setView:(v:DriverContactView|null)=>{view=v;}};
}
test('exact fresh view only, no stale controls or extra fields',async()=>{
  const f=fixture();assert.equal(await f.disclose(owner,scope.orderId,{kind:'view',view:empty}),true);
  assert.equal(await f.disclose(owner,scope.orderId,{kind:'view',view:{...empty,canRevoke:true}}),false);
  f.setView(null);assert.equal(await f.disclose(owner,scope.orderId,{kind:'view',view:empty}),false);
});
test('historical exact receipts including terminal revoke under current authority',async()=>{
  const f=fixture();
  assert.equal(await f.disclose(owner,scope.orderId,receipt(propose)),true);
  assert.equal(await f.disclose(driver,scope.orderId,receipt(accept)),true);
  assert.equal(await f.disclose(driver,scope.orderId,receipt(revoke)),true);
  assert.equal(await f.disclose(owner,scope.orderId,receipt(revoke)),false);
});
test('missing event, malformed history or excessive history deny',async()=>{
  for(const rows of [[p,a],[a,r],Array.from({length:301},()=>p)])
    assert.equal(await fixture(rows).disclose(driver,scope.orderId,receipt(revoke)),false);
});
test('mismatched receipt, scope, actor or proposal expiry deny',async()=>{
  const f=fixture();
  assert.equal(await f.disclose(owner,scope.orderId,receipt({...propose,expiresAt:2001})),false);
  assert.equal(await f.disclose(owner,scope.orderId,receipt({...propose,scopeEpoch:'g2'})),false);
  assert.equal(await f.disclose(owner,scope.orderId,{...receipt(propose),ack:{...receipt(propose).ack,requestId:id(99)}}),false);
  assert.equal(await f.disclose({...owner,userId:id(99)},scope.orderId,receipt(propose)),false);
});
test('release gate, final permission and epoch fences deny',async()=>{
  for(const mode of ['disable','denyFinal','change'] as const){
    const f=fixture();f[mode]();assert.equal(await f.disclose(driver,scope.orderId,receipt(revoke)),false);
  }
});
