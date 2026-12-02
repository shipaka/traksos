import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createConsultTariffAdminTransport} from '../../web/src/screens/consultTariffAdminTransport.ts';
const actorId='00000000-0000-4000-8000-000000000001',review={settingsAuditId:'101',pricingDigest:'a'.repeat(64),lastDecisionId:null};
const snapshot={kind:'review',review,status:'unapproved',prices:[{specialty:'electric',total:95000}],canApprove:true,canRevoke:false};
const confirmation='A'.repeat(43);
function fixture(){
  let generation='g1',active=true,confirmed=true,after=()=>{},fail=false;
  const calls:{path:string;body:unknown}[]=[];
  const deps={
    currentGrant:()=>({actorId,sessionMarker:'s1',generation}),active:()=>active,
    async confirm(){after();return confirmed?confirmation:null;},
    async post(path:string,body:unknown){calls.push({path,body});if(path.endsWith('/review'))return snapshot;if(fail)throw new Error('network');return {kind:'recorded',decision:'approve',revision:'consult-audit:102'};}
  };
  return {deps,calls,t:createConsultTariffAdminTransport(deps,true),change:()=>{generation='g2';},off:()=>{active=false;},cancel:()=>{confirmed=false;},onConfirm:(f:()=>void)=>{after=f;},fail:()=>{fail=true;}};
}
test('default-off and no fresh read cannot send a decision',async()=>{
  const f=fixture(),off=createConsultTariffAdminTransport(f.deps);
  assert.deepEqual(await off.read(),{kind:'unknown'});assert.deepEqual(await f.t.decide(review,'approve',true),{kind:'unknown'});assert.equal(f.calls.length,0);
});
test('explicit review and confirmation send one exact request and require another read',async()=>{
  const f=fixture();assert.deepEqual(await f.t.read(),snapshot);
  assert.deepEqual(await f.t.decide(review,'approve',true),{kind:'recorded',decision:'approve',revision:'consult-audit:102'});
  assert.deepEqual(f.calls,[{path:'/api/admin/consult/tariff/review',body:{}},{path:'/api/admin/consult/tariff/decision',body:{review,decision:'approve',confirmed:true,confirmation}}]);
  assert.deepEqual(await f.t.decide(review,'approve',true),{kind:'unknown'});assert.equal(f.calls.length,2);
});
test('scope change during confirmation or cancellation prevents decision send',async()=>{
  const f=fixture();await f.t.read();f.onConfirm(f.change);assert.deepEqual(await f.t.decide(review,'approve',true),{kind:'unknown'});assert.equal(f.calls.length,1);
  const g=fixture();await g.t.read();g.cancel();assert.deepEqual(await g.t.decide(review,'approve',true),{kind:'unknown'});assert.equal(g.calls.length,1);
});
test('network error discards reviewed snapshot; explicit invalidation also blocks send',async()=>{
  const f=fixture();await f.t.read();f.fail();assert.deepEqual(await f.t.decide(review,'approve',true),{kind:'unknown'});
  assert.deepEqual(await f.t.decide(review,'approve',true),{kind:'unknown'});assert.equal(f.calls.length,2);
  const g=fixture();await g.t.read();g.t.invalidate();assert.deepEqual(await g.t.decide(review,'approve',true),{kind:'unknown'});assert.equal(g.calls.length,1);
});

test('invalidation during pending confirmation prevents sending decision even if scope returns',async()=>{
  const f=fixture();await f.t.read();
  f.onConfirm(()=>f.t.invalidate());
  assert.deepEqual(await f.t.decide(review,'approve',true),{kind:'unknown'});
  assert.equal(f.calls.length,1);
});
