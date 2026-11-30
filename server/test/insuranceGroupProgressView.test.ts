import {test} from 'node:test';
import assert from 'node:assert/strict';
import {insuranceGroupProgressView} from '../../web/src/screens/insuranceGroupProgressView.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const groupId=id(1),a=id(2),b=id(3),c=id(4),requestId=id(5);
const snapshot=()=>({
  groupId,items:[
    {position:1,vehicleId:a,state:'not_created',retryable:true},
    {position:2,vehicleId:b,state:'created',requestId,requestStatus:'cancelled',insuranceStage:'received'},
    {position:3,vehicleId:c,state:'reconcile'},
    {position:4,state:'unavailable'},
  ],
  created:1,notCreated:1,reconcile:1,unavailable:1,retryVehicleIds:[a],allRequestsCreated:false,
});

test('partial group progress preserves order, canonical status and safe action eligibility',()=>{
  const view=insuranceGroupProgressView(groupId,snapshot())!;
  assert.ok(view);
  assert.equal(view.total,4);
  assert.deepEqual(view.items.map(r=>r.canPrepare),[true,false,false,false]);
  assert.equal(view.items[1].requestId,requestId);
  assert.equal(view.items[1].label,'Заявка отменена');
  assert.equal(view.items[2].label,'Требуется сверка заявки');
  assert.equal(view.items[3].vehicleId,undefined);
  assert.equal(view.allRequestsCreated,false);
});

test('group view fails closed for stale scope, forged retry, duplicate ID or malformed counts',()=>{
  assert.equal(insuranceGroupProgressView(id(9),snapshot()),null);
  for(const invalid of [
    {...snapshot(),retryVehicleIds:[a,c]},
    {...snapshot(),created:2},
    {...snapshot(),allRequestsCreated:true},
    {...snapshot(),items:[...snapshot().items.slice(0,3),{position:4,state:'unavailable',vehicleId:id(8)}]},
    {...snapshot(),items:[...snapshot().items.slice(0,2),{position:3,state:'reconcile',vehicleId:a},snapshot().items[3]]},
    {...snapshot(),items:[{...snapshot().items[0],position:2},...snapshot().items.slice(1)]},
    {...snapshot(),items:[snapshot().items[0],{...snapshot().items[1],requestId:'javascript:alert(1)'},...snapshot().items.slice(2)]},
  ])assert.equal(insuranceGroupProgressView(groupId,invalid),null);
});

test('unknown insurance states do not imply policy issuance or allow resubmission',()=>{
  const value={groupId,items:[{position:1,state:'created',vehicleId:b,requestId,requestStatus:'future_status',insuranceStage:'policy_sent'}],
    created:1,notCreated:0,reconcile:0,unavailable:0,retryVehicleIds:[],allRequestsCreated:true};
  const view=insuranceGroupProgressView(groupId,value)!;
  assert.equal(view.allRequestsCreated,true);
  assert.equal(view.items[0].label,'Заявка зарегистрирована');
  assert.equal(view.items[0].canPrepare,false);
});
