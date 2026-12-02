import test from 'node:test';
import assert from 'node:assert/strict';
import {incidentRef,incidentGrant,decodeIncidentHint,incidentHintFresh,incidentStepLabels} from '../../web/src/screens/adminOwnerIncidentHintView.ts';
const actorId='11111111-1111-1111-1111-111111111111';
const id='22222222-2222-2222-2222-222222222222';
const ref={source:'manual_intervention' as const,id,updatedAt:1000};
const grant={actorId,generation:'g1',ref};
const current={status:'current',...ref,nextStep:'inspect',retriesCompleted:0,scheduledNotBefore:null};

test('only canonical incident queue row is eligible and other row fields are not sent',()=>{
  assert.deepEqual(incidentRef({...ref,priority:'high',private:'ignored'}),ref);
  for(const v of [null,{...ref,source:'disputes'},{...ref,id:'bad'},{...ref,updatedAt:1.2}])
    assert.equal(incidentRef(v),null);
});
test('explicit parent grant must bind current actor and exact selected revision',()=>{
  assert.deepEqual(incidentGrant(grant,actorId,ref),grant);
  for(const v of [null,{...grant,actorId:id},{...grant,ref:{...ref,updatedAt:1001}},
    {...grant,ref:{...ref,id:actorId}},{...grant,generation:''},{...grant,token:'private'}])
    assert.equal(incidentGrant(v,actorId,ref),null);
});
test('strict minimal response rejects mismatched reference and extra or executable fields',()=>{
  assert.deepEqual(decodeIncidentHint(current,ref),current);
  for(const v of [{...current,id:actorId},{...current,updatedAt:1001},{...current,source:'disputes'},
    {...current,execute:true},{...current,nextStep:'retry_now'},{...current,retriesCompleted:21},
    {...current,retriesCompleted:-1},{...current,retriesCompleted:1.5}])
    assert.throws(()=>decodeIncidentHint(v,ref));
});
test('unavailable and stale remain distinct and contain no source details',()=>{
  for(const status of ['unavailable','stale']){
    assert.deepEqual(decodeIncidentHint({status},ref),{status});
    assert.throws(()=>decodeIncidentHint({status,id},ref));
  }
});
test('only an existing valid retry schedule can be displayed, not used as permission',()=>{
  const scheduled={...current,nextStep:'review_scheduled_retry',scheduledNotBefore:2000,retriesCompleted:1};
  assert.deepEqual(decodeIncidentHint(scheduled,ref),scheduled);
  for(const v of [{...scheduled,scheduledNotBefore:null},{...scheduled,scheduledNotBefore:999},
    {...scheduled,nextStep:'reconcile'},{...current,scheduledNotBefore:2000}])
    assert.throws(()=>decodeIncidentHint(v,ref));
  assert.match(incidentStepLabels.review_scheduled_retry,/Проверить ранее назначенный повтор/);
});
test('presentation lifetime uses monotonic elapsed time and rejects rollback or expiry',()=>{
  assert.equal(incidentHintFresh(100,100),true);
  assert.equal(incidentHintFresh(100,15099),true);
  assert.equal(incidentHintFresh(100,15100),false);
  assert.equal(incidentHintFresh(100,99),false);
  assert.equal(incidentHintFresh(100,NaN),false);
});

test('consumed retry displays reconciliation only and cannot advertise another scheduled time',()=>{
  const consumed={...current,nextStep:'reconcile_consumed_retry'};
  assert.deepEqual(decodeIncidentHint(consumed,ref),consumed);
  assert.throws(()=>decodeIncidentHint({...consumed,scheduledNotBefore:2000},ref));
  assert.match(incidentStepLabels.reconcile_consumed_retry,/повторный запуск запрещён/);
});
