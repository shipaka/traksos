import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeFleetDowntimeCauses,type DowntimeObservation,type VerifiedCause} from '../src/domain/fleetDowntimeCauses.ts';
const organizationId='org',vehicleId='truck',period={fromMs:0,toMs:100};
const o=(observationId:string,fromMs:number,toMs:number,state:'ready'|'down'='down',confirmed=true):DowntimeObservation=>
  ({vehicleId,observationId,sourceRef:observationId+'-source',fromMs,toMs,state,confirmed});
const cause=(x:DowntimeObservation,causeKey:string):VerifiedCause=>
  ({vehicleId:x.vehicleId,observationId:x.observationId,sourceRef:x.sourceRef,causeKey,causeLabel:causeKey,verificationRef:'verified-'+x.observationId});
const a=o('a',10,50),b=o('b',30,70),c=o('c',40,60,'ready');
const base={organizationId,period,members:[{vehicleId,fromMs:0,toMs:100}],causeCoverageComplete:true};
test('same cause across overlapping confirmed downtime counts union once; ready conflict stays unknown',()=>{
  const r=summarizeFleetDowntimeCauses({...base,evidence:[a,b,c],causes:[cause(a,'A'),cause(b,'A')]});
  assert.equal(r.confirmedDownMs,40);assert.equal(r.attributedMs,40);assert.equal(r.conflictMs,20);
  assert.equal(r.items[0].durationMs,40);assert.equal(r.items[0].affectedVehicles,1);
});
test('different simultaneous causes are ambiguous; never force a primary classification',()=>{
  const r=summarizeFleetDowntimeCauses({...base,evidence:[a,b],causes:[cause(a,'A'),cause(b,'B')]});
  assert.equal(r.confirmedDownMs,60);assert.equal(r.ambiguousMs,20);assert.equal(r.attributedMs,40);
  assert.deepEqual(r.items.map(i=>i.durationMs),[20,20]);
});
test('unclassified observation remains unknown cause and may overlap known cause',()=>{
  const r=summarizeFleetDowntimeCauses({...base,evidence:[a,b],causes:[cause(a,'A')],causeCoverageComplete:false});
  assert.equal(r.unclassifiedMs,20);assert.equal(r.ambiguousMs,20);assert.equal(r.attributedMs,20);
  assert.equal(r.causeCoverageComplete,false);
});
test('membership clipping and ignored unconfirmed observations preserve downtime denominator',()=>{
  const r=summarizeFleetDowntimeCauses({...base,members:[{vehicleId,fromMs:20,toMs:40}],
    evidence:[a,o('u',20,40,'ready',false)],causes:[cause(a,'A')]});
  assert.equal(r.exposureMs,20);assert.equal(r.confirmedDownMs,20);assert.equal(r.attributedMs,20);assert.equal(r.roadworthinessAssessed,false);
});
test('forged source, duplicate and cause on ready evidence fail closed',()=>{
  assert.throws(()=>summarizeFleetDowntimeCauses({...base,evidence:[a],causes:[{...cause(a,'A'),sourceRef:'other'}]}),/invalid_downtime/);
  assert.throws(()=>summarizeFleetDowntimeCauses({...base,evidence:[a],causes:[cause(a,'A'),cause(a,'A')]}),/invalid_downtime/);
  assert.throws(()=>summarizeFleetDowntimeCauses({...base,evidence:[c],causes:[cause(c,'A')]}),/invalid_downtime/);
});
