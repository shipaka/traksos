import test from 'node:test';
import assert from 'node:assert/strict';
import {cabinetAllowed,completionAllowed,sameCompletion,hintMatches,consumeCabinetHint,type CabinetContext,type CurrentCompletion} from '../../web/src/screens/masterNextWorkCabinetGate.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const g={actorId:id(1),sessionMarker:'local',generation:1};
const c:CabinetContext={managementEnabled:true,production:true,online:true,foreground:true,performerMode:true,masterRole:true,actorId:id(1),sessionMatches:true};
const completion:CurrentCompletion={completedOrderId:id(2),performerId:id(1),status:'completed',generation:1};
const h={enabled:true,masterId:id(1),completedOrderId:id(2),sessionMarker:'local',generation:1};
test('management context requires current authenticated master and explicit feature flag',()=>{
  assert.equal(cabinetAllowed(c,g,()=>true),true);
  for(const key of ['managementEnabled','production','online','foreground','performerMode','masterRole','sessionMatches'] as const)
    assert.equal(cabinetAllowed({...c,[key]:false},g,()=>true),false);
  assert.equal(cabinetAllowed({...c,actorId:id(3)},g,()=>true),false);
  assert.equal(cabinetAllowed(c,g,()=>false),false);
});
test('completion proof is actor-bound, valid and current',()=>{
  assert.equal(completionAllowed(g,completion,()=>true),true);
  assert.equal(completionAllowed(g,{...completion,performerId:id(3)},()=>true),false);
  assert.equal(completionAllowed(g,{...completion,generation:-1},()=>true),false);
  assert.equal(completionAllowed(g,completion,()=>{throw Error('private');}),false);
  assert.equal(sameCompletion(completion,{...completion,generation:2}),false);
});
test('hint must match exact completion and account session',()=>{
  assert.equal(hintMatches(h,g,completion),true);
  assert.equal(hintMatches({...h,completedOrderId:id(3)},g,completion),false);
  assert.equal(hintMatches({...h,sessionMarker:'other'},g,completion),false);
});
test('navigation consumes a live hint and invokes only existing incoming callback',()=>{
  const trace:string[]=[];
  assert.equal(consumeCabinetHint(()=>{trace.push('check');return true;},()=>trace.push('revoke'),()=>trace.push('incoming')),true);
  assert.deepEqual(trace,['check','check','revoke','incoming']);
});
test('revocation between checks suppresses navigation',()=>{
  let checked=0,opened=0,revoked=0;
  assert.equal(consumeCabinetHint(()=>++checked===1,()=>{revoked++;},()=>{opened++;}),false);
  assert.equal(opened,0);assert.equal(revoked,1);
});
