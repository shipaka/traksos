import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256} from '../src/util.ts';
import {stoTimeCommandKey,parseStoTimeCommand} from '../src/services/stoEmployeeWorkTimeStore.ts';
import {StoTimeRecovery,makeStoRecoveryEnvelope,stoRecoveryCommandKey,sealStoRecovery,openStoRecovery,
  decodeStoRecoveryReceipt,type StoRecoverySealed,type StoRecoveryStorage,type StoRecoveryFence} from '../../web/src/screens/stoEmployeeTimeRecovery.ts';
import type {StoTimeCommandContext,StoTimeCommand,StoTimeSnapshot} from '../../web/src/screens/stoEmployeeTimeCommand.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const context:StoTimeCommandContext={...scope,actorId:id(2),sessionEpoch:'session-1',authorityEpoch:'grant-1'};
const command:StoTimeCommand={...scope,action:'start',requestId:id(4),expectedRevision:0};
const summary:StoTimeSnapshot={receivedAt:110,value:{...scope,revision:1,state:'working',recordedClosedMs:0,
  activeSinceMs:100,startedAtMs:100,finishedAtMs:null,corrections:0}};
const receipt={requestId:id(4),state:'confirmed',revision:1,recordedAtMs:100};
async function fixture(){
  let current=true,row:StoRecoverySealed|null=null;
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const fence:StoRecoveryFence={slot:'opaque-session-slot-1',context,key,isCurrent:()=>current};
  const store:StoRecoveryStorage={
    reserve:async(_slot,candidate)=>row??(row=candidate),
    read:async()=>row,
    removeExact:async(_slot,expected)=>{
      if(!row||JSON.stringify(row)!==JSON.stringify(expected))return false;
      row=null;return true;
    }
  };
  return {store,fence,recovery:new StoTimeRecovery(store),revoke:()=>{current=false;},
    replace:(next:StoRecoverySealed)=>{row=next;}};
}
test('canonical fingerprints match server for self and Unicode correction',async()=>{
  const e=await makeStoRecoveryEnvelope(command,context);
  assert.equal(e.lookup.fingerprint,sha256(stoTimeCommandKey(parseStoTimeCommand(command))));
  const c={...scope,action:'correct' as const,requestId:id(5),expectedRevision:3,reason:' Уточнение 🚚 ',
    intervals:[{startMs:100,endMs:200}]};
  const owner:StoTimeCommandContext={...context,mode:'owner-correction',actorId:id(6)};
  assert.equal(stoRecoveryCommandKey(c),stoTimeCommandKey(parseStoTimeCommand(c)));
  const correction=await makeStoRecoveryEnvelope(c,owner);
  assert.equal(correction.lookup.fingerprint,sha256(stoTimeCommandKey(parseStoTimeCommand(c))));
  assert.equal(JSON.stringify(correction).includes('Уточнение'),false);
  assert.equal(JSON.stringify(correction).includes('intervals'),false);
});
test('encrypted envelope binds exact session slot, context and key; rejects corruption',async()=>{
  const f=await fixture(),e=await makeStoRecoveryEnvelope(command,context);
  const sealed=await sealStoRecovery(e,f.fence);
  assert.deepEqual(await openStoRecovery(sealed,f.fence),e);
  assert.notEqual((await sealStoRecovery(e,f.fence)).iv,sealed.iv);
  await assert.rejects(openStoRecovery(sealed,{...f.fence,slot:'opaque-session-slot-2'}));
  await assert.rejects(openStoRecovery(sealed,{...f.fence,context:{...context,authorityEpoch:'other'}}));
  await assert.rejects(openStoRecovery(sealed,{...f.fence,context:{...context,sessionEpoch:'other'}}));
  await assert.rejects(openStoRecovery({...sealed,ciphertext:(sealed.ciphertext[0]==='a'?'b':'a')+sealed.ciphertext.slice(1)},f.fence));
});
test('atomic reserve preserves first pending identity and blocks changed command',async()=>{
  const f=await fixture();
  const first=await f.recovery.reserve(command,f.fence);
  assert.deepEqual(await f.recovery.reserve(command,f.fence),first);
  await assert.rejects(f.recovery.reserve({...command,requestId:id(7)},f.fence));
  assert.deepEqual(await openStoRecovery(await f.store.read(f.fence.slot),f.fence),first);
});
test('restarted coordinator can inspect only exact receipt, then clear after fresh summary',async()=>{
  const f=await fixture(),e=await f.recovery.reserve(command,f.fence);
  const restored=new StoTimeRecovery(f.store);
  const result=await restored.inspect(f.fence,async lookup=>{
    assert.deepEqual(lookup,e.lookup);return receipt;
  },()=>105);
  assert.ok(result);
  assert.equal(await result.reconcile({...summary,receivedAt:104},111),false);
  assert.equal(await result.reconcile(summary,30105),false);
  assert.equal(await result.reconcile(summary,111),true);
  assert.equal(await f.store.read(f.fence.slot),null);
});
test('unconfirmed and malformed receipt cannot clear pending identity',async()=>{
  const f=await fixture(),e=await f.recovery.reserve(command,f.fence);
  const result=await f.recovery.inspect(f.fence,async()=>({requestId:id(4),state:'unconfirmed'}),()=>105);
  assert.ok(result);
  assert.equal(await result.reconcile(summary,111),false);
  assert.notEqual(await f.store.read(f.fence.slot),null);
  for(const raw of [{...receipt,revision:2},{...receipt,requestId:id(9)},{...receipt,recordedAtMs:-1},{...receipt,reason:'private'}])
    assert.throws(()=>decodeStoRecoveryReceipt(raw,e));
});
test('scope revocation during receipt lookup blocks result and preserves record',async()=>{
  const f=await fixture();await f.recovery.reserve(command,f.fence);
  await assert.rejects(f.recovery.inspect(f.fence,async()=>{f.revoke();return receipt;},()=>105));
  assert.notEqual(await f.store.read(f.fence.slot),null);
});
test('exact sealed compare-and-delete cannot erase a replaced record',async()=>{
  const f=await fixture(),e=await f.recovery.reserve(command,f.fence);
  const result=await f.recovery.inspect(f.fence,async()=>receipt,()=>105);
  assert.ok(result);
  f.replace(await sealStoRecovery(e,f.fence));
  assert.equal(await result.reconcile(summary,111),false);
  assert.notEqual(await f.store.read(f.fence.slot),null);
});
