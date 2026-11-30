import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fleetCostCapabilityEnabled,fleetCostCapabilityScope} from '../../web/src/screens/fleetCostCapabilityView.ts';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const garage=[{id:a,label:'A'},{id:b,label:'B'}];
test('capability visibility requires exact true response',()=>{
  assert.equal(fleetCostCapabilityEnabled({enabled:true}),true);
  for(const raw of [null,[],{}, {enabled:false},{enabled:1},{enabled:'true'},{enabled:true,payerId:a}])
    assert.equal(fleetCostCapabilityEnabled(raw),false);
});
test('capability scope is bound to valid current owner session and garage membership',()=>{
  const key=fleetCostCapabilityScope('s',a,garage);
  assert.ok(key);
  assert.equal(fleetCostCapabilityScope('s',a,[...garage].reverse()),key);
  assert.notEqual(fleetCostCapabilityScope('s',b,garage),key);
  assert.notEqual(fleetCostCapabilityScope('s2',a,garage),key);
  assert.notEqual(fleetCostCapabilityScope('s',a,[garage[0]]),key);
  assert.equal(fleetCostCapabilityScope('',a,garage),null);
  assert.equal(fleetCostCapabilityScope('s','bad',garage),null);
  assert.equal(fleetCostCapabilityScope('s',a,[]),null);
  assert.equal(fleetCostCapabilityScope('s',a,[garage[0],garage[0]]),null);
});
