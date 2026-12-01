import assert from 'node:assert/strict';
import test from 'node:test';
import { compareFleetRepairCosts, type ComparisonInput, type RepairEvidence, type Coverage } from '../src/domain/fleetRepairCostComparison.ts';

const row = (mode: 'internal'|'external', repairId: string, labor: string, materials: string): RepairEvidence => ({
  organizationId:'org', vehicleId:'vehicle', repairId, mode, workScopeId:'brake-job', vehicleClassId:'tractor',
  finishedAtMs:150, confirmationAtMs:220,
  costs:{
    labor:{coverage:'complete',allocations:[{canonicalLineId:repairId+'-l',kopecks:labor}]},
    materials:{coverage:'complete',allocations:[{canonicalLineId:repairId+'-m',kopecks:materials}]},
    downtime:{coverage:'complete',allocations:[]},
    other:{coverage:'complete',allocations:[]}
  }
});
const input = (repairs: RepairEvidence[], minimumSample=1): ComparisonInput => ({
  organizationId:'org', workScopeId:'brake-job', vehicleClassId:'tractor',
  period:{fromMs:100,toMs:200},asOfMs:250,minimumSample,
  coverage:{internal:'complete',external:'complete'},repairs
});
test('exact mean difference rather than unequal cohort totals, and explicit confirmed zero',()=>{
  const result=compareFleetRepairCosts(input([
    row('internal','i1','100','50'),row('internal','i2','101','50'),row('external','e1','300','50')
  ]));
  assert.equal(result.comparisonStatus,'comparable');
  assert.deepEqual(result.summaries[0].averageKopecks,{numerator:'301',denominator:2});
  assert.deepEqual(result.difference,{numerator:'399',denominator:'2'});
  assert.equal(result.summaries[0].components[2].totalKopecks,'0');
});
test('incomplete internal labor is unknown, not free; observed material remains separate',()=>{
  const r=row('internal','i','100','50');
  const incomplete={...r,costs:{...r.costs,labor:{coverage:'unavailable' as const,allocations:[]}}};
  const result=compareFleetRepairCosts(input([incomplete,row('external','e','200','100')]));
  assert.equal(result.comparisonStatus,'incomplete_evidence');
  assert.equal(result.summaries[0].components[0].observedKopecks,null);
  assert.equal(result.summaries[0].components[1].totalKopecks,'50');
  assert.equal(result.summaries[0].averageKopecks,null);
  assert.equal(result.difference,null);
});
test('sample limit, incomplete inventory and no evidence never produce a comparison',()=>{
  const i=input([row('internal','i','100','50'),row('external','e','200','100')],2);
  assert.equal(compareFleetRepairCosts(i).comparisonStatus,'insufficient_sample');
  const coverage={...i.coverage,external:'partial' as Coverage};
  assert.equal(compareFleetRepairCosts({...i,minimumSample:1,coverage}).comparisonStatus,'incomplete_evidence');
  const empty=compareFleetRepairCosts(input([]));
  assert.equal(empty.comparisonStatus,'insufficient_sample');
  assert.equal(empty.summaries[0].totalKopecks,null);
});
test('reject duplicate canonical allocations across modes and categories',()=>{
  const a=row('internal','i','100','50'), b=row('external','e','200','100');
  const conflict={...b,costs:{...b.costs,other:{coverage:'complete' as const,allocations:a.costs.labor.allocations}}};
  assert.throws(()=>compareFleetRepairCosts(input([a,conflict])),/invalid_repair_cost/);
  assert.throws(()=>compareFleetRepairCosts(input([a,a])),/invalid_repair_cost/);
});
test('reject foreign organization, incomparable work, future confirmation and half-open end',()=>{
  const a=row('internal','i','100','50');
  for(const change of [{organizationId:'foreign'},{workScopeId:'other'},{vehicleClassId:'trailer'},
    {confirmationAtMs:251},{finishedAtMs:200}])
    assert.throws(()=>compareFleetRepairCosts(input([{...a,...change}])),/invalid_repair_cost/);
});
test('integer precision survives amounts larger than safe JS integers',()=>{
  const r=compareFleetRepairCosts(input([
    row('internal','i','90071992547409930000','1'),row('external','e','90071992547409930000','2')
  ]));
  assert.deepEqual(r.difference,{numerator:'1',denominator:'1'});
});
