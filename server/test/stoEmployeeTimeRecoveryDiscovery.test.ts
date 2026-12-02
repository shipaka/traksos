import test from 'node:test';
import assert from 'node:assert/strict';
import {StoTimeCommandCoordinator,type StoTimeCommandContext,type StoTimeCommand,type StoTimeSnapshot} from '../../web/src/screens/stoEmployeeTimeCommand.ts';
import {StoTimeRecovery,makeStoRecoveryEnvelope,sealStoRecovery,type StoRecoveryStorage,type StoRecoverySealed,type StoRecoveryFence} from '../../web/src/screens/stoEmployeeTimeRecovery.ts';
import {discoverStoPendingBooking} from '../../web/src/screens/stoEmployeeTimeRecoveryDiscovery.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const context:StoTimeCommandContext={...scope,actorId:id(2),authorityEpoch:'grant-1',sessionEpoch:'session-1',mode:'self'};
const other={...context,bookingId:id(8)};
const command:StoTimeCommand={...scope,action:'start',requestId:id(4),expectedRevision:0};
const snapshot:StoTimeSnapshot={receivedAt:100,value:{...scope,revision:0,state:'not_started',recordedClosedMs:0,activeSinceMs:null,startedAtMs:null,finishedAtMs:null,corrections:0}};
async function fixture(){
  let row:StoRecoverySealed|null=null,live=true,grantLive=true;
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const fence:StoRecoveryFence={slot:'opaque-session-slot-1',context,key,isCurrent:()=>grantLive};
  const session={slot:fence.slot,key,actorId:context.actorId,sessionEpoch:context.sessionEpoch,isCurrent:()=>live};
  const store:StoRecoveryStorage={
    reserve:async(_slot,candidate)=>row??(row=candidate),
    read:async()=>row,
    removeExact:async()=>{throw Error('discovery must not mutate');}
  };
  const recovery=new StoTimeRecovery(store),coordinator=new StoTimeCommandCoordinator();
  const authorize=async(hint:Readonly<StoTimeCommandContext>)=>{assert.deepEqual(hint,context);return fence;};
  const input={session,recovery,coordinator,authorize,displayed:other,isCurrent:()=>live};
  return {input,fence,session,store,recovery,coordinator,authorize,
    save:()=>recovery.reserve(command,fence),revoke:()=>{live=false;},
    revokeGrant:()=>{grantLive=false;},replace:(v:StoRecoverySealed)=>{row=v;}};
}
test('empty authorized slot does not probe booking permission',async()=>{
  const f=await fixture();
  assert.deepEqual(await discoverStoPendingBooking({...f.input,authorize:async()=>{throw Error('unexpected');}}),{kind:'empty'});
});
test('same session can identify exact other booking without returning receipt identity or fingerprint',async()=>{
  const f=await fixture();await f.save();
  const result=await discoverStoPendingBooking(f.input);
  assert.deepEqual(result,{kind:'other-booking',context});
  assert.equal(JSON.stringify(result).includes(command.requestId),false);
  assert.equal(JSON.stringify(result).includes('fingerprint'),false);
  assert.deepEqual(await discoverStoPendingBooking({...f.input,displayed:context}),{kind:'same-booking',context});
});
test('wrong actor/session/slot and wrong key do not reach booking grant',async()=>{
  const f=await fixture();await f.save();
  const wrongKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  for(const session of [{...f.session,actorId:id(9)},{...f.session,sessionEpoch:'other'},
      {...f.session,slot:'opaque-session-slot-2'},{...f.session,key:wrongKey}]){
    let called=false;
    const r=await discoverStoPendingBooking({...f.input,session,authorize:async()=>{called=true;return f.fence;}});
    assert.deepEqual(r,{kind:'blocked'});assert.equal(called,false);
  }
});
test('denied or changed authority never discloses booking context',async()=>{
  const f=await fixture();await f.save();
  for(const grant of [null,{...f.fence,context:{...context,authorityEpoch:'new'}},{...f.fence,context:other}]){
    assert.deepEqual(await discoverStoPendingBooking({...f.input,authorize:async()=>grant}),{kind:'blocked'});
  }
  f.revokeGrant();
  assert.deepEqual(await discoverStoPendingBooking(f.input),{kind:'blocked'});
});
test('session revoked during grant request blocks result',async()=>{
  const f=await fixture();await f.save();
  assert.deepEqual(await discoverStoPendingBooking({...f.input,authorize:async()=>{f.revoke();return f.fence;}}),{kind:'blocked'});
  assert.notEqual(await f.store.read(f.session.slot),null);
});
test('changed sealed row during authorization blocks stale navigation hint',async()=>{
  const f=await fixture(),envelope=await makeStoRecoveryEnvelope(command,context);
  await f.save();
  const replacement=await sealStoRecovery(envelope,f.fence);
  assert.deepEqual(await discoverStoPendingBooking({...f.input,authorize:async()=>{f.replace(replacement);return f.fence;}}),{kind:'blocked'});
});
test('sending or mismatched memory operation is never reset during discovery',async()=>{
  const f=await fixture();await f.save();
  const attempt=f.coordinator.begin(context,snapshot,101,'start',id(4));
  assert.deepEqual(await discoverStoPendingBooking(f.input),{kind:'blocked'});
  f.coordinator.uncertain(attempt.attempt);
  assert.deepEqual(await discoverStoPendingBooking(f.input),{kind:'other-booking',context});
  const otherCoordinator=new StoTimeCommandCoordinator();
  const a=otherCoordinator.begin(other,{...snapshot,value:{...snapshot.value,bookingId:other.bookingId}},101,'start',id(5));
  otherCoordinator.uncertain(a.attempt);
  assert.deepEqual(await discoverStoPendingBooking({...f.input,coordinator:otherCoordinator}),{kind:'blocked'});
  assert.equal(otherCoordinator.snapshot()?.command.requestId,id(5));
});
