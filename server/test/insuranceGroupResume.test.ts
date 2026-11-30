import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recoveredGroupScope,canPrepareRecoveredVehicle} from '../../web/src/screens/insuranceGroupWorkflowScope.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const group={id:id(1),createdAt:'2026-11-30T12:00:00.000Z',vehicleCount:2};
const garage=[{id:id(2),label:'Тягач',fields:{}},{id:id(3),label:'Прицеп',fields:{}}];
const full=()=>({groupId:group.id,items:[
  {position:1,vehicleId:id(3),state:'not_created',retryable:true},
  {position:2,vehicleId:id(2),state:'created',requestId:id(4),requestStatus:'submitted',insuranceStage:'received'},
],created:1,notCreated:1,reconcile:0,unavailable:0,retryVehicleIds:[id(3)],allRequestsCreated:false});
test('recovery uses canonical group order and only prepares unsubmitted owned vehicles',()=>{
  const result=recoveredGroupScope(group,full(),garage);
  assert.ok(result?.draft);
  assert.deepEqual(result.draft.vehicleIds,[id(3),id(2)]);
  assert.equal(canPrepareRecoveredVehicle(result.draft,full(),garage,id(3)),true);
  assert.equal(canPrepareRecoveredVehicle(result.draft,full(),garage,id(2)),false);
  assert.equal(canPrepareRecoveredVehicle(result.draft,full(),garage.slice(1),id(3)),false);
  assert.equal(canPrepareRecoveredVehicle(result.draft,full(),[...garage,garage[0]!],id(3)),false);
});
test('partial recovery never invents membership and becomes read only after scope loss',()=>{
  const partial={...full(),items:[full().items[0],{position:2,state:'unavailable'}],created:0,unavailable:1};
  const result=recoveredGroupScope(group,partial,garage.slice(1));
  assert.ok(result);
  assert.equal(result.draft,null);
  assert.equal(result.view.items[1]?.vehicleId,undefined);
  const complete=recoveredGroupScope(group,full(),garage);
  assert.ok(complete?.draft);
  assert.equal(canPrepareRecoveredVehicle(complete.draft,partial,garage,id(3)),false);
  assert.equal(recoveredGroupScope(group,full(),garage.slice(1)),null);
});
test('wrong group, changed cardinality, duplicate members and unknown outcome cannot trigger submission',()=>{
  assert.equal(recoveredGroupScope({...group,id:id(9)},full(),garage),null);
  assert.equal(recoveredGroupScope({...group,vehicleCount:3},full(),garage),null);
  assert.equal(recoveredGroupScope(group,{...full(),items:[full().items[0],{...full().items[1],vehicleId:id(3)}]},garage),null);
  const uncertain={...full(),items:[{position:1,vehicleId:id(3),state:'reconcile'},full().items[1]],notCreated:0,reconcile:1,retryVehicleIds:[]};
  const result=recoveredGroupScope(group,uncertain,garage);
  assert.ok(result?.draft);
  assert.equal(canPrepareRecoveredVehicle(result.draft,uncertain,garage,id(3)),false);
});
