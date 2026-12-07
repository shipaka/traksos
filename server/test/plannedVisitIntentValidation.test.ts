import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkDecision,checkPage,checkReceipt,checkVehicles,utc} from '../../web/src/screens/plannedVisitIntentValidation.ts';
const item={id:'a',vehicle_id:'car',brand:'DAF',model:null,service:'diag',starts_at:'2099-12-07T08:00:00.000Z',ends_at:'2099-12-07T10:00:00.000Z',version:1,status:'awaiting_owner',submitted_by_me:true,requested_start_passed:false};
const page=(items:unknown[],hasMore=false)=>({kind:'planned_intents',page:1,pageSize:30,hasMore,items});
const receipt={kind:'planned_intent',id:'a',version:2,status:'owner_allowed'};
test('Moscow input round trips and rejects invalid calendar dates',()=>{
  assert.equal(utc('2099-12-07T11:00'),'2099-12-07T08:00:00.000Z');
  assert.equal(utc('2099-02-29T11:00'),null);
  assert.equal(utc('2099-12-07T24:00'),null);
});
test('list rejects wrong scope, version and duplicate IDs',()=>{
  assert.equal(checkPage(page([item]),1,'awaiting_owner').items.length,1);
  assert.throws(()=>checkPage(page([item]),2,'all'));
  assert.throws(()=>checkPage(page([item]),1,'rejected'));
  assert.throws(()=>checkPage(page([item,item]),1,'all'));
  assert.throws(()=>checkPage(page([{...item,version:0}]),1,'all'));
});
test('malformed rows and impossible dates never reach rendering',()=>{
  for(const row of [null,{...item,service:'invalid'},{...item,starts_at:'2099-02-29T08:00:00.000Z'},{...item,ends_at:item.starts_at},{...item,submitted_by_me:'true'},{...item,requested_start_passed:null}])
    assert.throws(()=>checkPage(page([row]),1,'all'));
  assert.throws(()=>checkPage(page([item],true),1,'all'));
});
test('receipt must confirm exact decision identity, version and direction',()=>{
  assert.deepEqual(checkDecision(receipt,{id:'a',version:1,allow:true}),receipt);
  for(const result of [null,{...receipt,id:'b'},{...receipt,version:3},{...receipt,status:'rejected'},{...receipt,id:' '}])
    assert.throws(()=>checkDecision(result,{id:'a',version:1,allow:true}));
  assert.throws(()=>checkReceipt({...receipt,version:0}));
});
test('vehicle list rejects duplicates and malformed values',()=>{
  const car={id:'car',brand:'DAF',model:null};
  assert.deepEqual(checkVehicles([car]),[car]);
  for(const result of [null,[null],[car,car],[{...car,plate:42}]])assert.throws(()=>checkVehicles(result));
});
