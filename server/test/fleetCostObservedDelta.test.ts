import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fleetCostObservedDelta} from '../../web/src/screens/fleetCostObservedDelta.ts';
import type {CostReport,CostVehicle} from '../../web/src/screens/fleetCostReportView.ts';
const vehicleId='00000000-0000-4000-8000-000000000001';
const vehicle=(amount:string,has=true):CostVehicle=>({vehicleId,observedKopecks:amount,
  movements:has?[{operationId:'fixture',date:'2026-10-01',amountKopecks:amount}]:[]});
const report=(a:CostVehicle,b:CostVehicle):CostReport=>({periods:[
  {period:{from:'2026-10-01',toExclusive:'2026-10-08'},vehicles:[a]},
  {period:{from:'2026-11-01',toExclusive:'2026-11-08'},vehicles:[b]}
]});
test('observed difference uses signed exact amounts including refunds',()=>{
  assert.equal(fleetCostObservedDelta(report(vehicle('1000'),vehicle('1500')),vehicleId),'500');
  assert.equal(fleetCostObservedDelta(report(vehicle('1000'),vehicle('-200')),vehicleId),'-1200');
  assert.equal(fleetCostObservedDelta(report(vehicle('1000'),vehicle('1000')),vehicleId),'0');
  assert.equal(fleetCostObservedDelta(report(vehicle('90071992547409930001'),vehicle('90071992547409930002')),vehicleId),'1');
});
test('no postings or missing vehicle are not treated as zero expenses',()=>{
  assert.equal(fleetCostObservedDelta(report(vehicle('0',false),vehicle('1000')),vehicleId),null);
  assert.equal(fleetCostObservedDelta(report(vehicle('1000'),vehicle('0',false)),vehicleId),null);
  assert.equal(fleetCostObservedDelta(report(vehicle('1000'),vehicle('1000')),'other'),null);
});
