import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareFleetCosts, type Evidence, type Period } from '../src/domain/fleetCostComparison.ts';
const first:Period={from:'2026-10-01',toExclusive:'2026-10-08',actualCoverage:'complete',outstandingCoverage:'complete'};
const second:Period={from:'2026-11-01',toExclusive:'2026-11-08',actualCoverage:'complete',outstandingCoverage:'complete'};
const row=(p:Partial<Evidence>={}):Evidence=>({source:'canonical-ledger',operationId:'op1',payerId:'owner1',vehicleId:'truck1',category:'repair',date:'2026-10-01',kind:'actual',amountKopecks:'100',...p});
const run=(evidence:Evidence[],periods:readonly [Period,Period]=[first,second])=>compareFleetCosts({payerId:'owner1',permittedVehicleIds:['truck1','truck2'],periods,evidence});
test('exact net actuals and outstanding snapshots remain distinct; duplicates do not inflate',()=>{
  const charge=row({amountKopecks:'9007199254740993'});
  const r=run([charge,charge,row({operationId:'refund',amountKopecks:'-3'}),row({kind:'outstanding',operationId:'bill',date:first.toExclusive,amountKopecks:'500'}),row({kind:'outstanding',operationId:'bill',date:second.toExclusive,amountKopecks:'200'})]);
  assert.equal(r.periods[0].vehicles[0].actualTotalKopecks,'9007199254740990');
  assert.equal(r.periods[0].vehicles[0].outstandingTotalKopecks,'500');
  assert.equal(r.periods[1].vehicles[0].outstandingTotalKopecks,'200');
  assert.equal(r.periods[0].vehicles[0].breakdown[0].details.length,3);
  assert.equal(r.periods[0].vehicles[1].actualTotalKopecks,'0');
});
test('incomplete coverage does not represent unknown money as zero',()=>{
  const r=run([row()], [{...first,actualCoverage:'partial',outstandingCoverage:'unavailable'},second]);
  assert.equal(r.periods[0].vehicles[0].actualObservedKopecks,'100');
  assert.equal(r.periods[0].vehicles[0].actualTotalKopecks,null);
  assert.equal(r.periods[0].vehicles[1].actualTotalKopecks,null);
  assert.equal(r.periods[0].vehicles[0].outstandingTotalKopecks,null);
});
test('conflicting duplicates are excluded across vehicles and periods',()=>{
  const r=run([row(),row({vehicleId:'truck2',date:'2026-11-01'}),row({operationId:'good',amountKopecks:'40'})]);
  assert.equal(r.conflictingOperations,1);
  assert.equal(r.periods[0].vehicles[0].actualObservedKopecks,'40');
  assert.equal(r.periods[0].vehicles[0].actualTotalKopecks,null);
  assert.equal(r.periods[1].vehicles[1].actualTotalKopecks,null);
});
test('foreign payer or vehicle cannot leak details; invalid amounts degrade coverage',()=>{
  const r=run([row({payerId:'foreign',operationId:'secret'}),row({vehicleId:'foreign-truck'}),row({amountKopecks:'1.5'})]);
  assert.equal(r.rejectedRows,3);
  assert.equal(r.periods[0].vehicles[0].breakdown.length,0);
  assert.equal(r.periods[0].vehicles[0].actualTotalKopecks,null);
  assert.ok(!JSON.stringify(r).includes('secret'));
});
test('calendar windows must be equal, disjoint and real dates',()=>{
  assert.throws(()=>run([],[first,{...second,toExclusive:'2026-11-09'}]));
  assert.throws(()=>run([],[first,{...first}]));
  assert.throws(()=>run([],[{...first,from:'2026-09-31'},second]));
});
