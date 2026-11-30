import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReliabilityResult } from '../src/domain/performerReliability.ts';
import { previewPerformerPriority } from '../src/domain/performerReliabilityProjection.ts';

const evidence = {seriousCauses:2,observedJobs:10,causeIds:['a','b']};
const normal: ReliabilityResult = {status:'normal',...evidence};
const demoted: ReliabilityResult = {status:'demotion_candidate',...evidence};
const insufficient: ReliabilityResult = {status:'insufficient_sample',...evidence};
const unknown: ReliabilityResult = {status:'unknown',reason:'incomplete_evidence'};
const safety: ReliabilityResult = {status:'manual_safety_review',causeIds:['s']};
const map = (entries: [string,ReliabilityResult][] = []) => new Map(entries);

test('preview stable-partitions eligible candidates before caller applies existing cap',()=>{
  const ids = Object.freeze(['d1','n1','d2','n2','low']);
  const result = previewPerformerPriority(ids,map([['d1',demoted],['n1',normal],['d2',demoted],['n2',normal],['low',insufficient],['outside',normal]]),true);
  assert.deepEqual(result,{status:'preview',orderedIds:['n1','n2','low','d1','d2'],demotedIds:['d1','d2']});
  assert.deepEqual(ids,['d1','n1','d2','n2','low']);
  if(result.status==='preview') assert.deepEqual(result.orderedIds.slice(0,4),['n1','n2','low','d1']);
});
test('all demoted or empty eligible sets retain existing order and count',()=>{
  assert.deepEqual(previewPerformerPriority(['b','a'],map([['a',demoted],['b',demoted]]),true),
    {status:'preview',orderedIds:['b','a'],demotedIds:['b','a']});
  assert.deepEqual(previewPerformerPriority([],map(),true),{status:'preview',orderedIds:[],demotedIds:[]});
});
test('disabled preview never applies a demotion or safety decision',()=>{
  assert.deepEqual(previewPerformerPriority(['a','b'],map([['a',demoted],['b',safety]]),false),
    {status:'disabled',orderedIds:['a','b'],demotedIds:[]});
});
test('unknown and absent assessments block preview without inventing a rank',()=>{
  assert.deepEqual(previewPerformerPriority(['a','b','c'],map([['a',demoted],['b',unknown]]),true),
    {status:'blocked',reason:'incomplete_evidence',candidateIds:['b','c']});
});
test('safety referral requires manual review even alongside unknown evidence',()=>{
  assert.deepEqual(previewPerformerPriority(['missing','s','d'],map([['s',safety],['d',demoted]]),true),
    {status:'blocked',reason:'manual_safety_review',candidateIds:['s']});
});
test('duplicate or malformed candidate ids block preview',()=>{
  for(const ids of [['a','a'],[''],[' a']])
    assert.deepEqual(previewPerformerPriority(ids,map([['a',normal]]),true),
      {status:'blocked',reason:'invalid_candidates',candidateIds:[]});
});
