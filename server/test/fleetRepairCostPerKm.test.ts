import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fleetRepairCostPerKm, type VehicleRepairSlice } from '../src/domain/fleetRepairCostPerKm.ts';
const period = { from: '2026-11-01T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' };
function vehicle(id: string, km: number, cost: number): VehicleRepairSlice {
  return { vehicleId: id,
    start: { at: period.from, km: 10000, continuityId: id, confirmed: true },
    end: { at: period.to, km: 10000 + km, continuityId: id, confirmed: true },
    expensesComplete: true,
    allocations: [{ id: 'alloc-' + id, at: period.from, kopecks: cost, confirmed: true }],
  };
}
test('weighted fleet rate uses sum of expenses and distance, not average rates', () => {
  const report = fleetRepairCostPerKm(period, [vehicle('a',1000,100000),vehicle('b',3000,900000)]);
  assert.equal(report.rows[0].kopecksPer1000Km,100000);
  assert.equal(report.rows[1].kopecksPer1000Km,300000);
  assert.equal(report.fleet.kopecksPer1000Km,250000);
  assert.equal(report.fleet.complete,true);
});
test('unknown, zero and incomplete data do not dilute included rate', () => {
  const a = vehicle('a',1000,100000);
  const b = { ...vehicle('b',0,900000) };
  const c = { ...vehicle('c',1000,900000), expensesComplete:false };
  const d = { ...vehicle('d',1000,900000), start:null };
  const report = fleetRepairCostPerKm(period,[a,b,c,d]);
  assert.equal(report.fleet.includedCount,1);
  assert.equal(report.fleet.kopecksPer1000Km,100000);
  assert.equal(report.fleet.complete,false);
  assert.ok(report.rows[1].reasons.includes('nonpositive_distance'));
  assert.ok(report.rows[2].reasons.includes('incomplete_expenses'));
  assert.ok(report.rows[3].reasons.includes('missing_odometer'));
  assert.equal(report.rows[2].repairCostKopecks,null);
});
test('unverified readings and odometer replacement are excluded', () => {
  const a = vehicle('a',1000,10000);
  a.end = { ...a.end!, confirmed:false, continuityId:'replacement' };
  const row = fleetRepairCostPerKm(period,[a]).rows[0];
  assert.ok(row.reasons.includes('unconfirmed_odometer'));
  assert.ok(row.reasons.includes('odometer_discontinuity'));
  assert.equal(row.kopecksPer1000Km,null);
});
test('duplicates across vehicles exclude both; no silent double counting', () => {
  const a = vehicle('a',1000,10000), b = vehicle('b',1000,10000);
  b.allocations = a.allocations;
  const report = fleetRepairCostPerKm(period,[a,b]);
  assert.equal(report.fleet.includedCount,0);
  assert.equal(report.fleet.kopecksPer1000Km,null);
  assert.ok(report.rows.every(r=>r.reasons.includes('duplicate_allocation')));
});
test('period end excluded for expenses; mismatched reading excluded', () => {
  const a = vehicle('a',1000,10000);
  a.allocations = [{ ...a.allocations[0], at:period.to }];
  a.start = { ...a.start!, at:period.to };
  const row = fleetRepairCostPerKm(period,[a]).rows[0];
  assert.ok(row.reasons.includes('invalid_expense'));
  assert.ok(row.reasons.includes('boundary_mismatch'));
});
test('verified zero expenses differ from missing expenses; refunds net once', () => {
  const a = { ...vehicle('a',1000,0), allocations:[] };
  const b = vehicle('b',2000,100001);
  b.allocations = [...b.allocations,{id:'refund',at:period.from,kopecks:-10000,confirmed:true}];
  const report = fleetRepairCostPerKm(period,[a,b]);
  assert.equal(report.rows[0].kopecksPer1000Km,0);
  assert.equal(report.rows[1].repairCostKopecks,90001);
  assert.equal(report.rows[1].kopecksPer1000Km,45001);
});
test('invalid period, duplicate vehicle and overflow fail explicitly', () => {
  assert.throws(()=>fleetRepairCostPerKm({from:period.to,to:period.from},[]),RangeError);
  const a = vehicle('a',1,Number.MAX_SAFE_INTEGER);
  assert.throws(()=>fleetRepairCostPerKm(period,[a,a]),RangeError);
  assert.throws(()=>fleetRepairCostPerKm(period,[a]),RangeError);
});
test('empty scope has no measured rate', () => {
  const report = fleetRepairCostPerKm(period,[]);
  assert.equal(report.fleet.complete,false);
  assert.equal(report.fleet.kopecksPer1000Km,null);
});
