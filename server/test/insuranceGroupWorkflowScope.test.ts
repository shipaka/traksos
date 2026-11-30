import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scopedInsuranceProgress,canPrepareGroupVehicle} from '../../web/src/screens/insuranceGroupWorkflowScope.ts';
import type {DraftReply} from '../../web/src/screens/insuranceGroupDraftActions.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const draft:DraftReply={id:id(1),vehicleIds:[id(2),id(3)],state:'draft',createdAt:'2026-11-30T08:00:00Z',replayed:false};
const garage=[{id:id(2),label:'Тягач',fields:{}},{id:id(3),label:'Прицеп',fields:{}}];
const progress=()=>({
  groupId:draft.id,items:[
    {position:1,vehicleId:id(2),state:'not_created',retryable:true},
    {position:2,vehicleId:id(3),state:'created',requestId:id(4),requestStatus:'submitted',insuranceStage:'received'},
  ],
  created:1,notCreated:1,reconcile:0,unavailable:0,retryVehicleIds:[id(2)],allRequestsCreated:false,
});
test('workflow accepts exact draft membership and only a current unsubmitted garage vehicle',()=>{
  assert.ok(scopedInsuranceProgress(draft,progress()));
  assert.equal(canPrepareGroupVehicle(draft,progress(),garage,id(2)),true);
  assert.equal(canPrepareGroupVehicle(draft,progress(),garage,id(3)),false);
  assert.equal(canPrepareGroupVehicle(draft,progress(),garage.slice(1),id(2)),false);
  assert.equal(canPrepareGroupVehicle(draft,progress(),[...garage,garage[0]],id(2)),false);
  assert.equal(canPrepareGroupVehicle(draft,null,garage,id(2)),false);
});
test('otherwise valid response from different or reordered group cannot authorize a form',()=>{
  const p=progress();
  assert.equal(scopedInsuranceProgress({...draft,id:id(9)},p),null);
  assert.equal(scopedInsuranceProgress({...draft,vehicleIds:[id(3),id(2)]},p),null);
  assert.equal(scopedInsuranceProgress({...draft,vehicleIds:[id(2)]},p),null);
  const changed={...p,items:[{...p.items[0],vehicleId:id(8)},p.items[1]],retryVehicleIds:[id(8)]};
  assert.equal(scopedInsuranceProgress(draft,changed),null);
});
test('redacted unavailable and reconciliation rows never authorize preparation',()=>{
  const p=progress();
  const unavailable={...p,items:[{position:1,state:'unavailable'},p.items[1]],
    notCreated:0,unavailable:1,retryVehicleIds:[]};
  assert.ok(scopedInsuranceProgress(draft,unavailable));
  assert.equal(canPrepareGroupVehicle(draft,unavailable,garage,id(2)),false);
  const reconcile={...p,items:[{position:1,state:'reconcile',vehicleId:id(2)},p.items[1]],
    notCreated:0,reconcile:1,retryVehicleIds:[]};
  assert.ok(scopedInsuranceProgress(draft,reconcile));
  assert.equal(canPrepareGroupVehicle(draft,reconcile,garage,id(2)),false);
});
