import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewPriorityRecovery } from '../src/domain/performerPriorityRecovery.ts';
import type { ReliabilityCause } from '../src/domain/performerReliability.ts';

const cause=(causeId:string,extra:Partial<ReliabilityCause>={}):ReliabilityCause=>({
  causeId,occurredAtMs:100,decidedAtMs:200,decision:'confirmed',severity:'serious',performerAtFault:true,...extra});
const base={nowMs:2000,demotedAtMs:300,demotionCauseIds:['a','b'],
  reliabilityPolicy:{observationMs:1000,demotionMs:200,minimumDistinctCauses:2,minimumObservedJobs:5},
  recoveryPolicy:{minimumElapsedMs:1000,minimumCleanJobs:5},completeEvidence:true,observedJobs:10,
  causes:[cause('a'),cause('b')],unresolvedSafetyReview:false,
  workEvidence:{complete:true,fromMs:300,throughMs:2000,cleanJobs:5}};
const preview=(overrides:Partial<Parameters<typeof previewPriorityRecovery>[0]>={})=>previewPriorityRecovery({...base,...overrides});

test('sustained work is a review candidate, not a timer-based restoration',()=>{
  assert.deepEqual(preview(),{status:'review_candidate',basis:'sustained_work'});
  assert.deepEqual(preview({workEvidence:null}),{status:'blocked',reason:'recovery_evidence_incomplete'});
  assert.deepEqual(preview({workEvidence:{...base.workEvidence,cleanJobs:4}}),{status:'blocked',reason:'recovery_requirements_not_met'});
  assert.deepEqual(preview({recoveryPolicy:null}),{status:'blocked',reason:'recovery_policy_required'});
});
test('explicit reversal or no-fault correction of original findings is separate from recovery',()=>{
  assert.deepEqual(preview({causes:[cause('a',{decision:'reversed'}),cause('b',{performerAtFault:false})],
    recoveryPolicy:null,workEvidence:null,observedJobs:1}),{status:'review_candidate',basis:'corrected_findings'});
  assert.deepEqual(preview({causes:[cause('a',{decision:'reversed'}),cause('b')],workEvidence:null}),
    {status:'blocked',reason:'recovery_evidence_incomplete'});
});
test('missing or contradictory evidence never implies restoration',()=>{
  assert.deepEqual(preview({causes:[cause('a')]}),{status:'blocked',reason:'incomplete_evidence'});
  assert.deepEqual(preview({completeEvidence:false}),{status:'blocked',reason:'incomplete_evidence'});
  assert.deepEqual(preview({causes:[cause('a'),cause('a',{decision:'reversed'}),cause('b')]}),
    {status:'blocked',reason:'incomplete_evidence'});
});
test('appeals and safety review are not automatic clearance',()=>{
  assert.deepEqual(preview({causes:[cause('a',{decision:'appealed'}),cause('b')]}),{status:'blocked',reason:'unresolved_review'});
  assert.deepEqual(preview({unresolvedSafetyReview:true}),{status:'blocked',reason:'safety_review'});
  assert.deepEqual(preview({causes:[...base.causes,cause('s',{severity:'safety'})]}),{status:'blocked',reason:'safety_review'});
});
test('new serious violation blocks clean-work recovery even outside current window',()=>{
  assert.deepEqual(preview({causes:[...base.causes,cause('c',{occurredAtMs:400,decidedAtMs:500})]}),
    {status:'blocked',reason:'new_serious_violation'});
  assert.deepEqual(preview({causes:[cause('a',{occurredAtMs:1800,decidedAtMs:1900}),cause('b',{occurredAtMs:1800,decidedAtMs:1900})]}),
    {status:'blocked',reason:'current_demotion'});
});
test('insufficient samples and incomplete work coverage block rehabilitation',()=>{
  assert.deepEqual(preview({observedJobs:1}),{status:'blocked',reason:'insufficient_sample'});
  assert.deepEqual(preview({workEvidence:{...base.workEvidence,throughMs:1999}}),{status:'blocked',reason:'recovery_evidence_incomplete'});
  assert.deepEqual(preview({demotionCauseIds:['a','a']}),{status:'blocked',reason:'invalid_input'});
});
