import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesCaseState,freezeAppeal,appealEvidence,reviewEvidence} from '../../web/src/screens/moderationRecovery20261209.ts';
test('exact case readback compares identity, state, decision and frozen note',()=>{
  const action={kind:'decide' as const,decision:'client',note:'Причина'};
  const state={id:'case1',status:'resolved',decision:'client',decisionNote:'Причина'};
  assert.equal(matchesCaseState('case1',state,action),true);
  assert.equal(matchesCaseState('case2',state,action),false);
  assert.equal(matchesCaseState('case1',{...state,decisionNote:'Другая причина'},action),false);
  assert.equal(matchesCaseState('case1',{...state,status:'open'},action),false);
});
test('priority and reopen reconciliation requires correct case and current state',()=>{
  const state={id:'case1',status:'open',priority:1,decision:null};
  assert.equal(matchesCaseState('case1',state,{kind:'priority',priority:1}),true);
  assert.equal(matchesCaseState('case1',state,{kind:'priority',priority:2}),false);
  assert.equal(matchesCaseState('case1',state,{kind:'reopen'}),true);
  assert.equal(matchesCaseState('case1',{...state,status:'resolved'},{kind:'reopen'}),false);
});
test('appeal evidence: unchanged historic text and unrelated case cannot confirm a write',()=>{
  const old=[{id:'a',kind:'appeal',text:'Исходное обращение'}];
  const attempt=freezeAppeal('Новое пояснение',old);
  assert.equal(appealEvidence(attempt,old),false);
  assert.equal(appealEvidence(attempt,[{id:'a',kind:'appeal',text:'Исходное обращение\n— Новое пояснение'}]),true);
  assert.equal(appealEvidence(attempt,[{id:'b',kind:'review',text:'Новое пояснение'}]),false);
  assert.equal(appealEvidence(attempt,[{id:'b',kind:'appeal',text:'Новое пояснение'}]),true);
  assert.equal(appealEvidence(attempt,[]),false);
  const same=freezeAppeal('Исходное обращение',old);
  assert.equal(appealEvidence(same,old),false);
});
test('only the exact review with explicit disputed status confirms a state',()=>{
  assert.equal(reviewEvidence('a',[{id:'b',disputed:true}]),false);
  assert.equal(reviewEvidence('a',[{id:'a',disputed:false}]),false);
  assert.equal(reviewEvidence('a',[{id:'a',disputed:true}]),true);
});
