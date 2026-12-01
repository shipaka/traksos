import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findFleetDefectRecurrences,defectEpisodes,type DefectHistory,type VerifiedEpisodeIdentity} from '../src/domain/fleetDefectRecurrence.ts';
import type {DefectEvent} from '../src/domain/fleetDefectLifecycle.ts';
const organizationId='org',vehicleId='truck';
const event=(id:string,atMs:number)=>({id,actorId:'staff',atMs});
function history(d:string,at:number,closed=false,reopenAt?:number):DefectHistory{
  const events:DefectEvent[]=[{...event(d+'r',at),kind:'reported',description:'Дефект'}];
  if(closed)events.push({...event(d+'a',at+1),kind:'assigned',responsibleId:'staff',dueMs:null},
    {...event(d+'s',at+2),kind:'repair_started',repairRef:'repair'},
    {...event(d+'p',at+3),kind:'repair_reported',evidenceRef:'evidence'},
    {...event(d+'c',at+4),kind:'confirmed',evidenceRef:'confirmed',reason:'Проверено'});
  if(reopenAt!==undefined)events.push({...event(d+'o',reopenAt),kind:'reopened',reason:'Повтор'});
  return {key:{ownerId:organizationId,vehicleId,defectId:d},events};
}
const identity=(d:string,startEventId=d+'r',code='E-001',namespace='TEBS',system='ECU'):VerifiedEpisodeIdentity=>
  ({defectId:d,startEventId,code,namespace,system,sourceRef:d+'source'});
const input={organizationId,vehicleId,fromMs:10,toMs:100,asOfMs:100,complete:true};
test('exact system/code after confirmed resolution links original and new episode',()=>{
  const r=findFleetDefectRecurrences({...input,histories:[history('a',1,true),history('b',20)],
    identities:[identity('a'),identity('b','br',' e-001 ')]});
  assert.equal(r.observedRepeatCount,1);assert.equal(r.items[0].previous.defectId,'a');assert.equal(r.items[0].gapMs,15);
  assert.equal(r.items[0].current.defectId,'b');assert.equal(r.diagnosisCreated,false);
});
test('reopening after confirmed repair is a new episode; reopening from review is not',()=>{
  const a=history('a',1,true,20);
  assert.equal(defectEpisodes([a],organizationId,vehicleId,100).length,2);
  const r=findFleetDefectRecurrences({...input,histories:[a],identities:[identity('a'),identity('a','ao')]});
  assert.equal(r.items[0].current.opening,'reopened_after_confirmation');
  const b=history('b',1,true);const events=[...b.events.slice(0,-1),{...event('bo',20),kind:'reopened' as const,reason:'Проверка не пройдена'}];
  assert.equal(defectEpisodes([{...b,events}],organizationId,vehicleId,100).length,1);
});
test('overlapping or simultaneous reports are not recurrence; no fuzzy code matching',()=>{
  const r=findFleetDefectRecurrences({...input,histories:[history('a',1),history('b',20),history('c',30)],
    identities:[identity('a'),identity('b'),identity('c','cr','E001')]});
  assert.equal(r.observedRepeatCount,0);assert.equal(r.observedOverlapCount,1);
  const s=findFleetDefectRecurrences({...input,histories:[history('a',1,true),history('b',20),history('c',20)],
    identities:[identity('a'),identity('b'),identity('c')]});
  assert.equal(s.observedRepeatCount,0);assert.equal(s.observedOverlapCount,2);
});
test('unknown identity and incomplete history remain explicit; different protocol does not match',()=>{
  const r=findFleetDefectRecurrences({...input,complete:false,histories:[history('a',1,true),history('b',20),history('c',30)],
    identities:[identity('a'),identity('b','br','E-001','OTHER')]});
  assert.equal(r.observedRepeatCount,0);assert.equal(r.observedUnclassifiedCount,1);assert.equal(r.identityCoverageComplete,false);
});
test('foreign scope, duplicate identity and identity without episode fail closed',()=>{
  assert.throws(()=>findFleetDefectRecurrences({...input,histories:[history('a',1,true)],identities:[identity('a'),identity('a')]}),/invalid_recurrence/);
  assert.throws(()=>findFleetDefectRecurrences({...input,histories:[],identities:[identity('a')]}),/invalid_recurrence/);
  const h=history('a',1);assert.throws(()=>defectEpisodes([{...h,key:{...h.key,vehicleId:'foreign'}}],organizationId,vehicleId,100),/invalid_recurrence/);
});
