import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparePerformerPriority} from '../src/domain/performerPriorityComparison.ts';
import type {ReliabilityResult} from '../src/domain/performerReliability.ts';

const normal:ReliabilityResult={status:'normal',seriousCauses:0,observedJobs:10,causeIds:[]};
const demoted:ReliabilityResult={status:'demotion_candidate',seriousCauses:2,observedJobs:10,causeIds:['x','y']};
const fixture=(pairs:[string,ReliabilityResult][])=>({source:'synthetic_complete_fixture' as const,assessments:new Map(pairs)});
test('partial real snapshot cannot authorize even diagnostic reranking',()=>{
  assert.deepEqual(comparePerformerPriority(['a','b','c'],2,{source:'registered_partial_snapshot'}),
    {status:'blocked',reason:'incomplete_evidence',baselineIds:['a','b']});
});
test('synthetic comparison applies priority before existing cap and reports membership changes',()=>{
  const ids=Object.freeze(['a','b','c','d']);
  assert.deepEqual(comparePerformerPriority(ids,2,fixture([['a',demoted],['b',normal],['c',normal],['d',demoted]])),
    {status:'synthetic_comparison',baselineIds:['a','b'],proposedIds:['b','c'],enteredIds:['c'],exitedIds:['a'],
      retainedMoves:[{id:'b',from:2,to:1}],demotedIds:['a','d']});
  assert.deepEqual(ids,['a','b','c','d']);
});
test('too few reliable candidates preserves count and relative ordering',()=>{
  const result=comparePerformerPriority(['a','b','c'],8,fixture([['a',demoted],['b',normal],['c',demoted]]));
  assert.equal(result.status,'synthetic_comparison');
  if(result.status==='synthetic_comparison')assert.deepEqual(result.proposedIds,['b','a','c']);
});
test('unknown or safety assessment blocks comparison, including outside cap',()=>{
  assert.deepEqual(comparePerformerPriority(['a','b'],1,fixture([['a',normal]])),
    {status:'blocked',reason:'incomplete_evidence',baselineIds:['a']});
  assert.deepEqual(comparePerformerPriority(['a','b'],1,fixture([['a',normal],['b',{status:'manual_safety_review',causeIds:['s']}]])),
    {status:'blocked',reason:'manual_safety_review',baselineIds:['a']});
});
test('invalid candidate list or cap is rejected',()=>{
  assert.equal(comparePerformerPriority(['a','a'],2,fixture([])).status,'blocked');
  assert.equal(comparePerformerPriority(['a'],0,fixture([])).status,'blocked');
});
