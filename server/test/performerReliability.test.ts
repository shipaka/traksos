import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessPerformerReliability, type ReliabilityCause } from '../src/domain/performerReliability.ts';

const policy = { observationMs: 1000, demotionMs: 200, minimumDistinctCauses: 2, minimumObservedJobs: 5 };
const base = { nowMs: 2000, policy, completeEvidence: true, observedJobs: 10 };
const cause = (causeId: string, extra: Partial<ReliabilityCause> = {}): ReliabilityCause =>
  ({ causeId, occurredAtMs: 1800, decidedAtMs: 1900, decision: 'confirmed', severity: 'serious', performerAtFault: true, ...extra });
const assess = (causes: ReliabilityCause[], overrides: Partial<Parameters<typeof assessPerformerReliability>[0]> = {}) =>
  assessPerformerReliability({ ...base, causes, ...overrides });

test('only repeated distinct confirmed serious causes produce a candidate', () => {
  assert.equal(assess([cause('a')]).status, 'normal');
  assert.equal(assess([cause('a'),cause('a')]).status, 'normal');
  assert.deepEqual(assess([cause('b'),cause('a')]), {status:'demotion_candidate',seriousCauses:2,observedJobs:10,causeIds:['a','b']});
});

test('pending, appealed, reversed, ordinary or no-fault incidents do not penalize', () => {
  for (const extra of [{decision:'pending'}, {decision:'appealed'}, {decision:'reversed'}, {severity:'ordinary'}, {performerAtFault:false}] as Partial<ReliabilityCause>[]) {
    assert.equal(assess([cause('a'),cause('b',extra)]).status,'normal');
  }
});

test('low sample is not a sanction and incomplete or conflicting evidence is unknown', () => {
  assert.equal(assess([cause('a'),cause('b')],{observedJobs:4}).status,'insufficient_sample');
  assert.deepEqual(assess([cause('a'),cause('b')],{completeEvidence:false}),{status:'unknown',reason:'incomplete_evidence'});
  assert.deepEqual(assess([cause('a'),cause('a',{decision:'reversed'})]),{status:'unknown',reason:'conflicting_cause'});
});

test('explicit observation and demotion windows expire at exclusive boundaries', () => {
  assert.equal(assess([cause('a',{occurredAtMs:1000}),cause('b')]).status,'normal');
  const old=[cause('a',{decidedAtMs:1800}),cause('b',{decidedAtMs:1800})];
  assert.equal(assess(old).status,'normal');
  assert.equal(assess(old,{nowMs:1999}).status,'demotion_candidate');
});

test('confirmed safety cause requires separate manual review, even if old or low sample', () => {
  assert.deepEqual(assess([cause('s',{severity:'safety',occurredAtMs:1,decidedAtMs:2})],{observedJobs:0}),
    {status:'manual_safety_review',causeIds:['s']});
  assert.equal(assess([cause('s',{severity:'safety',decision:'reversed'})]).status,'normal');
});

test('missing policy, non-repeat threshold, future or malformed evidence fail closed', () => {
  assert.deepEqual(assess([],{policy:null}),{status:'unknown',reason:'invalid_policy'});
  assert.deepEqual(assess([],{policy:{...policy,minimumDistinctCauses:1}}),{status:'unknown',reason:'invalid_policy'});
  assert.deepEqual(assess([cause('a',{decidedAtMs:2001})]),{status:'unknown',reason:'invalid_evidence'});
  assert.deepEqual(assess([cause(' ')]),{status:'unknown',reason:'invalid_evidence'});
});
