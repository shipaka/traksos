import {test} from 'node:test';
import assert from 'node:assert/strict';
import {costWorkflowScope,costWorkflowRequest,sameCostWorkflowRequest,isOrderLedgerEnvelope} from '../../web/src/screens/fleetCostWorkflowScope.ts';
import type {FleetCostSelection} from '../../web/src/screens/fleetCostSelection.ts';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const garage=[{id:a,label:'A'},{id:b,label:'B'}];
const request:FleetCostSelection={vehicleIds:[a,b],periods:[{from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}]};
test('workflow scope binds session and owner to current garage',()=>{
  const key=costWorkflowScope('s',a,garage);
  assert.equal(key,costWorkflowScope('s',a,[...garage].reverse()));
  assert.notEqual(key,costWorkflowScope('s',b,garage));
  assert.notEqual(key,costWorkflowScope('new',a,garage));
  assert.notEqual(key,costWorkflowScope('s',a,[garage[0]]));
});
test('workflow revalidates request against current garage and exact submitted period',()=>{
  const checked=costWorkflowRequest(request,garage);
  assert.ok(checked);
  assert.notEqual(checked,request);
  assert.ok(sameCostWorkflowRequest(checked,request));
  assert.equal(costWorkflowRequest(request,[garage[0]]),null);
  assert.equal(sameCostWorkflowRequest({...checked,vehicleIds:[b,a]},request),false);
  assert.equal(sameCostWorkflowRequest({...checked,periods:[checked.periods[0],{from:'2026-12-01',toExclusive:'2026-12-08'}]},request),false);
});
test('workflow only accepts explicit order ledger and no bank verification envelope',()=>{
  assert.equal(isOrderLedgerEnvelope({source:'order_ledger',bankVerified:false}),true);
  for(const raw of [null,[],{}, {source:'order_ledger'}, {source:'order_ledger',bankVerified:true},
    {source:'combined',bankVerified:false},{source:'order_ledger',bankVerified:'false'}])
    assert.equal(isOrderLedgerEnvelope(raw),false);
});
