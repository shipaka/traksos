import {test} from 'node:test';
import assert from 'node:assert/strict';
import {insuranceGroupProgress,type InsuranceGroupOutcome} from '../src/domain/insuranceGroupProgress.ts';

const id=(n:number)=>'12345678-1234-4234-8234-'+String(n).padStart(12,'0');
const ownerId=id(1),a=id(2),b=id(3),c=id(4),d=id(5),requestId=id(6);
const created:InsuranceGroupOutcome={ownerId,vehicleId:a,state:'created',requestId};
const missing:InsuranceGroupOutcome={ownerId,vehicleId:b,state:'not_created',retryable:true};
const plan=(outcomes:InsuranceGroupOutcome[],vehicleIds=[a,b,c,d],maxVehicles=4)=>
  insuranceGroupProgress({ownerId,vehicleIds,outcomes,maxVehicles});

test('mixed group results preserve garage selection order and distinguish missing outcomes',()=>{
  const result=plan([{ownerId,vehicleId:d,state:'not_created',retryable:false},missing,created]);
  assert.deepEqual(result.items,[
    {vehicleId:a,state:'created',requestId},
    {vehicleId:b,state:'not_created',retryable:true},
    {vehicleId:c,state:'unknown'},
    {vehicleId:d,state:'not_created',retryable:false},
  ]);
  assert.deepEqual(result.retryVehicleIds,[b]);
  assert.deepEqual(result.reconcileVehicleIds,[c]);
  assert.equal(result.created,1);
  assert.equal(result.notCreated,2);
  assert.equal(result.unknown,1);
  assert.equal(result.allRequestsCreated,false);
});
test('no observed result means reconcile, not submit again',()=>{
  const result=plan([{ownerId,vehicleId:a,state:'unknown'}],[a,b]);
  assert.deepEqual(result.retryVehicleIds,[]);
  assert.deepEqual(result.reconcileVehicleIds,[a,b]);
});
test('all requests created is not a claim of policy issuance or payment',()=>{
  const result=plan([created,{ownerId,vehicleId:b,state:'created',requestId:id(7)}],[a,b]);
  assert.equal(result.allRequestsCreated,true);
  assert.equal(result.created,2);
  assert.deepEqual(result.retryVehicleIds,[]);
  assert.deepEqual(result.reconcileVehicleIds,[]);
  assert.equal('paid' in result,false);
  assert.equal('policyIssued' in result,false);
});
test('reject duplicate selections, conflicting outcomes, repeated request identifiers and foreign owners',()=>{
  for(const run of [
    ()=>plan([],[a,a]),
    ()=>plan([created,{ownerId,vehicleId:a,state:'unknown'}]),
    ()=>plan([created,{ownerId,vehicleId:b,state:'created',requestId}]),
    ()=>plan([{...created,ownerId:id(99)}]),
    ()=>plan([{...created,vehicleId:id(99)}]),
    ()=>plan([created],[b]),
  ])assert.throws(run,/invalid_insurance_group_snapshot/);
});
test('strictly reject malformed status, raw extra fields, and absent or invalid policy limit',()=>{
  for(const run of [
    ()=>plan([{...created,document:'private-fixture'} as InsuranceGroupOutcome]),
    ()=>plan([{ownerId,vehicleId:a,state:'not_created',retryable:'yes'} as unknown as InsuranceGroupOutcome]),
    ()=>plan([{ownerId,vehicleId:a,state:'paid'} as unknown as InsuranceGroupOutcome]),
    ()=>plan([],[a,b],1),
    ()=>plan([],[a],NaN),
    ()=>plan([],[]),
    ()=>plan([],['invalid']),
  ])assert.throws(run,/invalid_insurance_group_snapshot/);
});
