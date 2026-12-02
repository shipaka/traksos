import test from 'node:test';
import assert from 'node:assert/strict';
import {StoTimeCommandCoordinator,type StoTimeCommandContext,type StoTimeSnapshot} from '../../web/src/screens/stoEmployeeTimeCommand.ts';
import {StoTimeRecovery,type StoRecoveryStorage,type StoRecoverySealed,type StoRecoveryFence} from '../../web/src/screens/stoEmployeeTimeRecovery.ts';
import {dispatchStoDurableAttempt,reconcileStoDurable} from '../../web/src/screens/stoEmployeeTimeDurableDispatch.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const context:StoTimeCommandContext={...scope,actorId:id(2),sessionEpoch:'session-1',authorityEpoch:'grant-1'};
const before:StoTimeSnapshot={receivedAt:100,value:{...scope,revision:0,state:'not_started',recordedClosedMs:0,activeSinceMs:null,startedAtMs:null,finishedAtMs:null,corrections:0}};
const after:StoTimeSnapshot={receivedAt:110,value:{...scope,revision:1,state:'working',recordedClosedMs:0,activeSinceMs:100,startedAtMs:100,finishedAtMs:null,corrections:0}};
const ack={requestId:id(4),revision:1,recordedAtMs:100,replayed:false};
const receipt={requestId:id(4),revision:1,recordedAtMs:100,state:'confirmed'};
async function fixture(){
  let row:StoRecoverySealed|null=null,live=true,failed=false,stale=false;
  const calls:string[]=[];
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const fence:StoRecoveryFence={slot:'opaque-session-slot-1',context,key,isCurrent:()=>live};
  const store:StoRecoveryStorage={
    reserve:async(_slot,candidate)=>{calls.push('reserve');if(failed)throw Error('storage unavailable');return row??(row=candidate);},
    read:async()=>{calls.push('read');return row;},
    removeExact:async(_slot,expected)=>{calls.push('remove');if(JSON.stringify(expected)!==JSON.stringify(row))return false;row=null;return true;}
  };
  const coordinator=new StoTimeCommandCoordinator(),cap={recovery:new StoTimeRecovery(store),fence:()=>fence};
  const attempt=coordinator.begin(context,before,101,'start',id(4));
  const dispatch=(send=async()=>{calls.push('send');return ack;})=>dispatchStoDurableAttempt(coordinator,context,attempt,cap,()=>live,()=>!stale,send);
  const recover=(raw:unknown=receipt,s=after,c=coordinator)=>reconcileStoDurable(c,context,cap,()=>live,
    async()=>{calls.push('receipt');return raw;},async()=>{calls.push('summary');return s;},()=>105+(calls.includes('summary')?10:0));
  return {coordinator,cap,store,calls,dispatch,recover,attempt,fail:()=>{failed=true;},revoke:()=>{live=false;},stale:()=>{stale=true;}};
}
test('durable reservation precedes command, ack retains record until reconciliation',async()=>{
  const f=await fixture();assert.equal(await f.dispatch(),true);
  assert.deepEqual(f.calls,['reserve','send']);assert.equal(f.coordinator.snapshot()?.phase,'confirmed');
  assert.notEqual(await f.store.read('opaque-session-slot-1'),null);
});
test('failed storage and duplicate attempt never send',async()=>{
  const f=await fixture();f.fail();
  assert.equal(await f.dispatch(),false);assert.equal(await f.dispatch(),false);
  assert.deepEqual(f.calls,['reserve']);assert.equal(f.coordinator.snapshot()?.phase,'uncertain');
});
test('freshness lost or grant revoked during reserve blocks network',async()=>{
  for(const kind of ['stale','revoke'] as const){
    const f=await fixture();
    const old=f.store.reserve;
    f.store.reserve=async(slot,sealed)=>{const saved=await old(slot,sealed);f[kind]();return saved;};
    assert.equal(await f.dispatch(),false);assert.equal(f.calls.includes('send'),false);
    assert.equal(f.coordinator.snapshot()?.phase,'uncertain');
  }
});
test('concurrent attempt cannot dispatch twice',async()=>{
  const f=await fixture();
  const result=await Promise.all([f.dispatch(),f.dispatch()]);
  assert.equal(result.filter(Boolean).length,1);assert.equal(f.calls.filter(x=>x==='send').length,1);
});
test('uncertain network result is resolved by receipt then fresh summary, never replay',async()=>{
  const f=await fixture();assert.equal(await f.dispatch(async()=>{f.calls.push('send');throw Error('network');}),false);
  assert.equal(await f.recover(), 'confirmed');
  assert.equal(f.coordinator.snapshot(),null);
  assert.ok(f.calls.indexOf('receipt')<f.calls.indexOf('summary'));
  assert.ok(f.calls.indexOf('summary')<f.calls.indexOf('remove'));
  assert.equal(f.calls.filter(x=>x==='send').length,1);
});
test('unconfirmed receipt and stale summary preserve pending record',async()=>{
  const f=await fixture();await f.dispatch();
  assert.equal(await f.recover({requestId:id(4),state:'unconfirmed'}),'unconfirmed');
  assert.equal(await f.recover(receipt,{...after,receivedAt:104}),'blocked');
  assert.notEqual(f.coordinator.snapshot(),null);assert.equal(f.calls.includes('remove'),false);
});
test('after restart no command body is required and receipt-only reconciliation works',async()=>{
  const f=await fixture();await f.dispatch();
  const restored=new StoTimeCommandCoordinator();
  assert.equal(await f.recover(receipt,after,restored),'confirmed');
  assert.equal(restored.snapshot(),null);
  assert.equal(await f.store.read('opaque-session-slot-1'),null);
});
