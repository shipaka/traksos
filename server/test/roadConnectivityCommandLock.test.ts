import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roadCommandLockName,runRoadCommandLock,type RoadLockProvider} from '../../web/src/roadConnectivityCommandLock.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const fence=()=>({signal:new AbortController().signal,current:()=>true});
function deferred(){
  let resolve!:()=>void;
  const promise=new Promise<void>(yes=>{resolve=yes;});
  return {promise,resolve};
}
test('lock name is stable across session changes and distinct per scope',async()=>{
  const name=await roadCommandLockName(scope);
  assert.match(name,/^traksos-road-command-v1:[0-9a-f]{64}$/);
  assert.equal(await roadCommandLockName({...scope}),name);
  assert.notEqual(await roadCommandLockName({...scope,orderId:'33333333-3333-4333-8333-333333333333'}),name);
  assert.notEqual(await roadCommandLockName({...scope,accountId:'44444444-4444-4444-8444-444444444444'}),name);
});
test('unavailable and denied providers never execute work',async()=>{
  const fail=async()=>assert.fail('unexpected work');
  assert.equal(await runRoadCommandLock('scope',fence(),fail,undefined),'unavailable');
  assert.equal(await runRoadCommandLock('scope',fence(),fail,async(_name,grant)=>grant(false)),'busy');
  assert.equal(await runRoadCommandLock('scope',fence(),fail,async()=>{throw Error('disabled');}),'unavailable');
});
test('two cooperating tabs cannot overlap and a busy command is not queued',async()=>{
  let held=false,calls=0;
  const provider:RoadLockProvider=async(_name,grant)=>{
    if(held){await grant(false);return;}
    held=true;try{await grant(true);}finally{held=false;}
  };
  const started=deferred(),finish=deferred();
  const first=runRoadCommandLock('scope',fence(),async()=>{calls++;started.resolve();await finish.promise;},provider);
  await started.promise;
  assert.equal(await runRoadCommandLock('scope',fence(),async()=>{calls++;},provider),'busy');
  assert.equal(calls,1);finish.resolve();
  assert.equal(await first,'completed');
  await Promise.resolve();
  assert.equal(calls,1);
  assert.equal(await runRoadCommandLock('scope',fence(),async()=>{calls++;},provider),'completed');
  assert.equal(calls,2);
});
test('late grant after acquisition timeout cannot start mutation',async()=>{
  const late=deferred(),returned=deferred();let calls=0;
  const provider:RoadLockProvider=async(_name,grant)=>{await late.promise;await grant(true);returned.resolve();};
  assert.equal(await runRoadCommandLock('scope',fence(),async()=>{calls++;},provider,5),'unavailable');
  late.resolve();await returned.promise;
  assert.equal(calls,0);
});
test('abort before grant prevents stale work',async()=>{
  const controller=new AbortController(),late=deferred(),returned=deferred();let calls=0;
  const provider:RoadLockProvider=async(_name,grant)=>{await late.promise;await grant(true);returned.resolve();};
  const result=runRoadCommandLock('scope',{signal:controller.signal,current:()=>true},async()=>{calls++;},provider);
  controller.abort();
  assert.equal(await result,'cancelled');late.resolve();await returned.promise;assert.equal(calls,0);
});
test('revoked running command retains lock until real work settles',async()=>{
  const controller=new AbortController(),started=deferred(),finish=deferred();
  let held=false;
  const provider:RoadLockProvider=async(_name,grant)=>{held=true;try{await grant(true);}finally{held=false;}};
  const result=runRoadCommandLock('scope',{signal:controller.signal,current:()=>true},async()=>{started.resolve();await finish.promise;},provider,1000);
  await started.promise;controller.abort();await Promise.resolve();assert.equal(held,true);
  finish.resolve();assert.equal(await result,'cancelled');await Promise.resolve();assert.equal(held,false);
});
test('work failure is not misreported as busy or unavailable',async()=>{
  await assert.rejects(runRoadCommandLock('scope',fence(),async()=>{throw Error('write outcome unknown');},async(_name,grant)=>grant(true)),/write outcome unknown/);
});
test('stale context at grant and duplicate callbacks never execute twice',async()=>{
  let live=true,calls=0;
  assert.equal(await runRoadCommandLock('scope',{signal:new AbortController().signal,current:()=>live},async()=>{calls++;},async(_name,grant)=>{live=false;await grant(true);}), 'cancelled');
  assert.equal(calls,0);
  assert.equal(await runRoadCommandLock('scope',fence(),async()=>{calls++;},async(_name,grant)=>{await grant(true);await grant(true);}), 'completed');
  assert.equal(calls,1);
});
