import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {miniReportOwnerAuthority,type MiniOwnerAuthorityOptions} from '../src/services/miniReportAnnotationOwnerAuthority.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const target={actorId:id(1),reportOwnerId:id(1),reportId:id(2)};
function setup(){
  const state={user:{id:id(1),owner_id:null as string|null,roles:['client'],status:'active',
    deleted_at:null as unknown,delete_requested_at:null as unknown,admin_preview_until:null as unknown},
    subscription:{owner_id:id(1),account_id:id(3),active:true},
    report:{garage_vehicle_id:id(4) as string|null,garage_trailer_id:null as string|null,
      diagnostic_order_id:null as string|null},
    asset:{id:id(4)} as {id:string}|null, calls:[] as string[],
    finalActive:true, subCalls:0, epoch:undefined as unknown};
  const q={async one(sql:string){
    if(sql.includes('from users')){state.calls.push('user');return state.user;}
    if(sql.includes('from mini_subscriptions')){
      state.calls.push('subscription');state.subCalls++;
      return {...state.subscription,active:state.subscription.active&&(state.subCalls===1||state.finalActive)};
    }
    if(sql.includes('from mini_private_reports')){state.calls.push('report');return state.report;}
    if(sql.includes('from vehicles')){state.calls.push('truck');return state.asset;}
    if(sql.includes('from garage_trailers')){state.calls.push('trailer');assert.match(sql,/archived_at is null/);return state.asset;}
    throw new Error('unexpected query');
  }} as unknown as Queryable;
  const options:MiniOwnerAuthorityOptions={enabled:true,sandboxInstance:false,credentialHash:'a'.repeat(64),
    async lockedEpoch(_q,t){state.calls.push('epoch');return state.epoch===undefined
      ? {...t,organizationId:id(5),authorityEpoch:'epoch-7'}:state.epoch;}};
  return {state,options,run:(t=target)=>miniReportOwnerAuthority(options)(q,t)};
}
test('own truck report uses current credential, actual scope and independent epoch',async()=>{
  const h=setup();
  assert.deepEqual(await h.run(),{...target,organizationId:id(5),scope:{kind:'truck',id:id(4)},
    authorityEpoch:'epoch-7',canAnnotate:true});
  assert.deepEqual(h.state.calls,['user','subscription','report','truck','epoch','subscription']);
});
test('current own unarchived trailer can be authorized independently',async()=>{
  const h=setup();h.state.report.garage_vehicle_id=null;h.state.report.garage_trailer_id=id(4);
  const grant=await h.run();
  assert.deepEqual(grant,{...target,organizationId:id(5),scope:{kind:'trailer',id:id(4)},
    authorityEpoch:'epoch-7',canAnnotate:true});
  assert.ok(h.state.calls.includes('trailer'));
});
test('disabled, sandbox, malformed credential and cross-owner deny before reads',async()=>{
  for(const patch of [{enabled:false},{sandboxInstance:true},{credentialHash:'not-hash'}]){
    const h=setup();Object.assign(h.options,patch);assert.equal(await h.run(),null);
    assert.deepEqual(h.state.calls,[]);
  }
  const h=setup();assert.equal(await h.run({...target,reportOwnerId:id(9)}),null);
  assert.deepEqual(h.state.calls,[]);
});
test('blocked, deleted, preview, pending deletion and driver accounts deny',async()=>{
  for(const patch of [{status:'blocked'},{deleted_at:'date'},{delete_requested_at:'date'},
    {admin_preview_until:'date'},{roles:['client','driver']},{roles:['master']},{owner_id:id(9)}]){
    const h=setup();Object.assign(h.state.user,patch);assert.equal(await h.run(),null);
    assert.deepEqual(h.state.calls,['user']);
  }
});
test('expired or revoked credential and final expiry deny',async()=>{
  const a=setup();a.state.subscription.active=false;assert.equal(await a.run(),null);
  const b=setup();b.state.finalActive=false;assert.equal(await b.run(),null);
});
test('unlinked, mixed, order-linked or lost asset authority denies',async()=>{
  for(const patch of [{garage_vehicle_id:null},{garage_trailer_id:id(4)},
    {diagnostic_order_id:id(6)}]){
    const h=setup();Object.assign(h.state.report,patch);assert.equal(await h.run(),null);
  }
  const h=setup();h.state.asset=null;assert.equal(await h.run(),null);
  assert.ok(!h.state.calls.includes('epoch'));
});
test('missing or mismatched authoritative epoch is not synthesized',async()=>{
  const base={ownerId:id(1),accountId:id(3),scope:{kind:'truck',id:id(4)},
    organizationId:id(5),authorityEpoch:'epoch-7'};
  for(const value of [null,{...base,accountId:id(9)},{...base,ownerId:id(9)},
    {...base,scope:{kind:'truck',id:id(9)}},{...base,authorityEpoch:''}]){
    const h=setup();h.state.epoch=value;assert.equal(await h.run(),null);
  }
});
