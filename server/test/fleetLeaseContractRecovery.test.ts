import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {FleetLeaseContractRecovery,decodeLeaseRecoveryIntent,type LeaseRecoveryStore,
  type LeaseRecoverySealed,type LeaseRecoveryFence,type LeaseRecoveryTransport} from '../../web/src/screens/fleetLeaseContractRecovery.ts';
if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});
const intent={request_id:'00000000-0000-4000-8000-000000000001',
  intent_id:'00000000-0000-4000-8000-000000000002',expected_revision:3};
const context={actorId:'00000000-0000-4000-8000-000000000003',sessionEpoch:'session1',
  authorityEpoch:'authority1',slot:'opaque_slot_123456789'};
async function fixture(){
  const state={record:null as LeaseRecoverySealed|null,current:true,reserveError:false,
    reconcile:true,remove:true,appendError:false,appendAck:{status:'saved',request_id:intent.request_id,revision:4} as unknown,
    receiptAck:{status:'confirmed',request_id:intent.request_id,revision:4} as unknown};
  const calls:string[]=[];
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const fence:LeaseRecoveryFence={context:{...context},key,isCurrent:()=>state.current};
  const store:LeaseRecoveryStore={
    async reserve(slot,s){assert.equal(slot,context.slot);calls.push('reserve');
      if(state.record)return false;state.record={...s};if(state.reserveError)throw Error('unknown commit');return true;},
    async read(slot){assert.equal(slot,context.slot);calls.push('read');return state.record;},
    async removeExact(slot,s){assert.equal(slot,context.slot);calls.push('remove');
      if(!state.remove||JSON.stringify(s)!==JSON.stringify(state.record))return false;
      state.record=null;return true;}
  };
  const transport:LeaseRecoveryTransport={
    async append(i){calls.push('append');assert.deepEqual(i,intent);assert.ok(state.record);
      if(state.appendError)throw Error('network');return state.appendAck;},
    async receipt(i){calls.push('receipt');assert.deepEqual(i,intent);return state.receiptAck;},
    async reconcile(i,r){calls.push('reconcile');assert.deepEqual(i,intent);assert.equal(r,4);return state.reconcile;}
  };
  return {state,calls,fence,store,transport,coordinator:new FleetLeaseContractRecovery(store,transport)};
}
test('strict opaque intent shape, no additional private fields',()=>{
  assert.deepEqual(decodeLeaseRecoveryIntent(intent),intent);
  for(const x of [null,{...intent,expected_revision:-1},{...intent,expected_revision:2147483647},
    {...intent,document_id:'secret'},{...intent,intent_id:'bad'}])assert.throws(()=>decodeLeaseRecoveryIntent(x));
});
test('durable reservation before append; exact ack and fresh reconciliation before cleanup',async()=>{
  const f=await fixture();
  assert.deepEqual(await f.coordinator.submit(intent,f.fence),{status:'confirmed',revision:4});
  assert.deepEqual(f.calls,['reserve','append','reconcile','remove']);assert.equal(f.state.record,null);
});
test('network loss leaves encrypted receipt hint; new coordinator performs lookup only',async()=>{
  const f=await fixture();f.state.appendError=true;
  assert.equal((await f.coordinator.submit(intent,f.fence)).status,'unresolved');
  assert.ok(f.state.record);assert.equal(JSON.stringify(f.state.record).includes(intent.request_id),false);
  const reopened=new FleetLeaseContractRecovery(f.store,f.transport);
  assert.deepEqual(await reopened.recover(f.fence),{status:'confirmed',revision:4});
  assert.equal(f.calls.filter(x=>x==='append').length,1);assert.equal(f.state.record,null);
});
test('two coordinators contend for same slot; only reservation winner may send',async()=>{
  const f=await fixture();f.state.appendError=true;
  const other=new FleetLeaseContractRecovery(f.store,f.transport);
  const results=await Promise.all([f.coordinator.submit(intent,f.fence),other.submit(intent,f.fence)]);
  assert.deepEqual(results.map(x=>x.status).sort(),['blocked','unresolved']);
  assert.equal(f.calls.filter(x=>x==='append').length,1);
});
test('unknown reservation commit blocks first send and preserves recovery record',async()=>{
  const f=await fixture();f.state.reserveError=true;
  assert.equal((await f.coordinator.submit(intent,f.fence)).status,'blocked');
  assert.ok(f.state.record);assert.equal(f.calls.includes('append'),false);
});
test('unavailable or wrong receipt and failed fresh reconciliation preserve record',async()=>{
  const f=await fixture();f.state.appendAck={status:'saved',request_id:intent.request_id,revision:5};
  assert.equal((await f.coordinator.submit(intent,f.fence)).status,'unresolved');
  for(const response of [{status:'unavailable'},{status:'confirmed',request_id:intent.intent_id,revision:4},
    {status:'confirmed',request_id:intent.request_id,revision:4,extra:true}]){
    f.state.receiptAck=response;assert.equal((await f.coordinator.recover(f.fence)).status,'unresolved');assert.ok(f.state.record);
  }
  f.state.receiptAck={status:'confirmed',request_id:intent.request_id,revision:4};
  f.state.reconcile=false;assert.equal((await f.coordinator.recover(f.fence)).status,'unresolved');assert.ok(f.state.record);
  f.state.reconcile=true;f.state.remove=false;assert.equal((await f.coordinator.recover(f.fence)).status,'unresolved');assert.ok(f.state.record);
});
test('changed session/authority, corrupted ciphertext or extractable key cannot disclose receipt',async()=>{
  const f=await fixture();f.state.appendError=true;await f.coordinator.submit(intent,f.fence);
  assert.equal((await f.coordinator.recover({...f.fence,context:{...context,sessionEpoch:'other'}})).status,'blocked');
  assert.equal((await f.coordinator.recover({...f.fence,context:{...context,authorityEpoch:'other'}})).status,'blocked');
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  assert.equal((await f.coordinator.recover({...f.fence,key})).status,'blocked');
  f.state.record!.ciphertext='00'.repeat(32);
  assert.equal((await f.coordinator.recover(f.fence)).status,'blocked');
  assert.equal(f.calls.includes('receipt'),false);
});
test('late response after account invalidation cannot confirm or erase reservation',async()=>{
  const f=await fixture();
  const coordinator=new FleetLeaseContractRecovery(f.store,{...f.transport,async append(){f.state.current=false;return f.state.appendAck;}});
  assert.equal((await coordinator.submit(intent,f.fence)).status,'unresolved');
  assert.ok(f.state.record);assert.equal(f.calls.includes('remove'),false);
});
