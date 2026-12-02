import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
import {probeRoadLock,inspectReadOnlyRoadReceipt} from '../../web/src/roadConnectivityLockSupport.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
const ack={status:'recorded',recordedAt:note.observedAt,note};
const fence=()=>({signal:new AbortController().signal,current:()=>true});
const recorded=async()=>({kind:'recorded' as const,receipt:ack});
test('successful and busy lock probes are compatible, with no mutation callback',async()=>{
  for(const granted of [true,false]){
    let probes=0;
    assert.equal(await probeRoadLock(scope,fence(),async(name,grant)=>{
      assert.match(name,/^traksos-road-command-v1:[0-9a-f]{64}$/);probes++;await grant(granted);
    }),'available');
    assert.equal(probes,1);
  }
});
test('denied or incomplete provider fails closed to read-only',async()=>{
  assert.equal(await probeRoadLock(scope,fence(),async()=>{throw Error('disabled');}),'readonly');
  assert.equal(await probeRoadLock(scope,fence(),async()=>{}),'readonly');
});
test('cancelled compatibility probe never enables replacement context',async()=>{
  const abort=new AbortController();let calls=0;
  abort.abort();
  assert.equal(await probeRoadLock(scope,{signal:abort.signal,current:()=>true},async()=>{calls++;}),null);
  assert.equal(calls,0);
});
test('read-only exact receipt is inspected without replacing or deleting pending record',async()=>{
  let reads=0,lookups=0;
  assert.equal(await inspectReadOnlyRoadReceipt(scope,note,fence(),async()=>{reads++;return {...note};},async actual=>{
    lookups++;assert.deepEqual(actual,note);return recorded();
  }),'recorded');
  assert.equal(reads,2);assert.equal(lookups,1);
});
test('missing receipt remains unconfirmed and invalid outcome never proves delivery',async()=>{
  assert.equal(await inspectReadOnlyRoadReceipt(scope,note,fence(),async()=>note,async()=>({kind:'not_confirmed',reason:'receipt_only'})),'unconfirmed');
  await assert.rejects(inspectReadOnlyRoadReceipt(scope,note,fence(),async()=>note,async()=>({kind:'not_confirmed',reason:'policy'})),/Unconfirmed receipt/);
  await assert.rejects(inspectReadOnlyRoadReceipt(scope,note,fence(),async()=>note,async()=>({kind:'recorded',receipt:{...ack,note:{...note,observation:'none'}}})),/Unconfirmed receipt/);
});
test('replacement before lookup never queries wrong record',async()=>{
  assert.equal(await inspectReadOnlyRoadReceipt(scope,note,fence(),async()=>({...note,observation:'none'}),async()=>assert.fail('lookup')),'changed');
});
test('disappearance or replacement during lookup suppresses prior receipt attribution',async()=>{
  for(const replacement of [null,{...note,observation:'none' as const}]){
    let reads=0;
    assert.equal(await inspectReadOnlyRoadReceipt(scope,note,fence(),async()=>++reads===1?note:replacement,recorded),'changed');
  }
});
test('session revocation during lookup or wrong displayed scope denies receipt',async()=>{
  let live=true;
  await assert.rejects(inspectReadOnlyRoadReceipt(scope,note,{signal:new AbortController().signal,current:()=>live},async()=>note,async()=>{live=false;return recorded();}),/context changed/);
  await assert.rejects(inspectReadOnlyRoadReceipt({...scope,orderId:'44444444-4444-4444-8444-444444444444'},note,fence(),async()=>assert.fail('read'),recorded),/Invalid local note/);
});
