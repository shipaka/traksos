import test from 'node:test';
import assert from 'node:assert/strict';
import { partFailureCohort, type FailureCohortPolicy, type InstallationObservation } from '../src/domain/partFailureCohort.ts';
const part={manufacturerId:'maker',articleId:'A-1',variantId:'V1'};
const policy:FailureCohortPolicy={part,metric:'days',threshold:30,installedFrom:'2026-01-01',installedBefore:'2026-02-01',asOf:'2026-03-01'};
const row=(id:string, observation:InstallationObservation['observation'], rest:Partial<InstallationObservation>={}):InstallationObservation =>
  ({installationId:id,part,installedOn:'2026-01-01',installationConfirmed:true,installedKm:1000,observation,...rest});
test('failure cohort keeps censored and unknown outcomes separate',()=>{
  const result=partFailureCohort(policy,[
    row('1',{kind:'failure',confirmed:true,on:'2026-01-20',cause:'installation',causeConfirmed:true}),
    row('2',{kind:'failure',confirmed:true,on:'2026-01-10',cause:'manufacturing'}),
    row('3',{kind:'functioning',confirmed:true,on:'2026-01-31'}),
    row('4',{kind:'functioning',confirmed:true,on:'2026-01-10'}),
    row('5',null),row('6',null,{installationConfirmed:false}),
  ]);
  assert.equal(result.confirmedInstallations,5);
  assert.equal(result.earlyFailure,2);
  assert.equal(result.reachedThreshold,1);
  assert.equal(result.pendingFollowup,1);
  assert.equal(result.unknownOutcome,1);
  assert.equal(result.excludedUnconfirmed,1);
  assert.equal(result.earlyFailureCauses.installation,1);
  assert.equal(result.earlyFailureCauses.manufacturing,0);
  assert.equal(result.earlyFailureCauses.unknown,1);
  assert.deepEqual(result.observedBounds,{minimumNumerator:2,maximumNumerator:4,denominator:5});
});
test('exact variant, installation period, and threshold boundary',()=>{
  const result=partFailureCohort(policy,[
    row('1',{kind:'failure',confirmed:true,on:'2026-01-31'}),
    row('2',null,{part:{...part,variantId:'V2'}}),
    row('3',null,{installedOn:'2026-02-01'}),
  ]);
  assert.equal(result.confirmedInstallations,1);
  assert.equal(result.earlyFailure,0);
  assert.equal(result.reachedThreshold,1);
});
test('mileage evidence requires non-decreasing integer readings',()=>{
  const result=partFailureCohort({...policy,metric:'km',threshold:500},[
    row('1',{kind:'failure',confirmed:true,on:'2026-01-10',km:1499}),
    row('2',{kind:'failure',confirmed:true,on:'2026-01-10',km:999}),
    row('3',{kind:'functioning',confirmed:true,on:'2026-01-11',km:1500}),
    row('4',{kind:'failure',confirmed:true,on:'2026-01-10'}),
  ]);
  assert.equal(result.earlyFailure,1);
  assert.equal(result.reachedThreshold,1);
  assert.equal(result.unknownOutcome,2);
});
test('future, unconfirmed and invalid observations are unknown',()=>{
  const result=partFailureCohort(policy,[
    row('1',{kind:'failure',confirmed:true,on:'2026-03-02'}),
    row('2',{kind:'failure',confirmed:false,on:'2026-01-09'}),
    row('3',{kind:'failure',confirmed:true,on:'2026-02-30'}),
  ]);
  assert.equal(result.unknownOutcome,3);
  assert.equal(result.earlyFailure,0);
});
test('rejects duplicate cohort installations and malformed policy',()=>{
  assert.throws(()=>partFailureCohort(policy,[row('1',null),row('1',null)]),/duplicate_installation/);
  assert.throws(()=>partFailureCohort({...policy,threshold:0},[]),/invalid_failure_cohort_policy/);
  assert.throws(()=>partFailureCohort({...policy,installedFrom:'2026-02-30'},[]),/invalid_failure_cohort_policy/);
  assert.equal(partFailureCohort(policy,[]).observedBounds,null);
});
