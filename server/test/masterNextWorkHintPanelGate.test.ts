import test from 'node:test';
import assert from 'node:assert/strict';
import {masterHintPanelAllowed,openMasterHintIncoming,type MasterHintPanelContext} from '../../web/src/screens/masterNextWorkHintPanelGate.ts';
import type {MasterHintGrant,MasterHintViewState} from '../../web/src/screens/masterNextWorkHintView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const g:MasterHintGrant={enabled:true,masterId:id(1),completedOrderId:id(2),generation:1,sessionMarker:'local'};
const c:MasterHintPanelContext={enabled:true,actorId:id(1),masterRole:true,performerMode:true,foreground:true,online:true,production:true,sessionMatches:true};
test('panel requires all live context and explicit grant',()=>{
  assert.equal(masterHintPanelAllowed(c,g,()=>true),true);
  for(const k of ['enabled','masterRole','performerMode','foreground','online','production','sessionMatches'] as const){
    assert.equal(masterHintPanelAllowed({...c,[k]:false},g,()=>true),false);
  }
  assert.equal(masterHintPanelAllowed(c,null,()=>true),false);
});
test('foreign actor, invalid generation and malformed grant fail closed',()=>{
  for(const grant of [{...g,masterId:id(3)},{...g,completedOrderId:'bad'},{...g,generation:-1},
    {...g,sessionMarker:''},{...g,enabled:false}]){
    assert.equal(masterHintPanelAllowed(c,grant,()=>true),false);
  }
  assert.equal(masterHintPanelAllowed({...c,actorId:null},g,()=>true),false);
});
test('parent authorization denial or exception prevents panel',()=>{
  assert.equal(masterHintPanelAllowed(c,g,()=>false),false);
  assert.equal(masterHintPanelAllowed(c,g,()=>{throw Error('private');}),false);
});
test('click consumes only a live hint before existing incoming callback',()=>{
  const calls:string[]=[];
  assert.equal(openMasterHintIncoming(()=>{calls.push('check');return true;},()=>{calls.push('state');return 'existing_invite';},
    ()=>calls.push('invalidate'),()=>calls.push('incoming')),true);
  assert.deepEqual(calls,['check','state','check','invalidate','incoming']);
});
test('stale or loading click cannot open incoming through hint',()=>{
  for(const state of ['hidden','loading'] as MasterHintViewState[]){
    let opened=0,invalidated=0;
    assert.equal(openMasterHintIncoming(()=>true,()=>state,()=>{invalidated++;},()=>{opened++;}),false);
    assert.equal(opened,0);assert.equal(invalidated,1);
  }
});
test('revocation between state check and navigation denies click',()=>{
  let checked=0,opened=0,invalidated=0;
  assert.equal(openMasterHintIncoming(()=>++checked===1,()=> 'existing_invite',
    ()=>{invalidated++;},()=>{opened++;}),false);
  assert.equal(checked,2);assert.equal(opened,0);assert.equal(invalidated,1);
});
