import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetRepairMileage,type RepairMileageScope,type RepairMileageSnapshot} from '../src/services/fleetRepairMileageEvidence.ts';
const payerId='00000000-0000-4000-8000-000000000001';
const vehicleId='00000000-0000-4000-8000-000000000002';
const other='00000000-0000-4000-8000-000000000003';
const from='2026-11-01T00:00:00.000Z',to='2026-12-01T00:00:00.000Z',asOf='2026-12-01T06:00:00.000Z';
const ownershipEpoch='epoch-1';
const grant:RepairMileageScope={payerId,period:{from,to},asOf,vehicles:[{vehicleId,ownershipEpoch}]};
function fixture():RepairMileageSnapshot {
  return {vehicles:[{payerId,vehicleId,ownershipEpoch,from,to,distanceCoverage:'complete',expenseCoverage:'complete',
    start:{at:from,km:1000,continuityId:'odo-1',confirmedAt:from},
    end:{at:to,km:3000,continuityId:'odo-1',confirmedAt:asOf}}],
    allocations:[{canonicalLineId:'line-1',payerId,vehicleId,ownershipEpoch,currency:'RUB',purpose:'repair',
      attributedAt:from,reconciledAt:asOf,netKopecks:'600000'}]};
}
test('exact scope produces rate without exposing source line or ownership epoch',()=>{
  const report=projectFleetRepairMileage(grant,fixture());
  assert.equal(report.fleet.kopecksPer1000Km,300000);
  assert.equal(report.fleet.complete,true);
  assert.ok(!JSON.stringify(report).includes('line-1'));
  assert.ok(!JSON.stringify(report).includes('epoch-1'));
});
test('partial posted expense evidence cannot become complete cost',()=>{
  const raw=fixture();raw.vehicles[0].expenseCoverage='partial';
  const report=projectFleetRepairMileage(grant,raw);
  assert.equal(report.fleet.kopecksPer1000Km,null);
  assert.equal(report.rows[0].repairCostKopecks,null);
  assert.equal(report.sourceCoverage[0].expenses,'partial');
});
test('absent vehicle or partial distance is not a measured zero',()=>{
  const raw=fixture();raw.vehicles[0].distanceCoverage='partial';
  assert.equal(projectFleetRepairMileage(grant,raw).rows[0].distanceKm,null);
  const empty=projectFleetRepairMileage(grant,{vehicles:[],allocations:[]});
  assert.equal(empty.fleet.excludedCount,1);
  assert.equal(empty.rows[0].repairCostKopecks,null);
});
test('complete reconciled empty expense source is zero',()=>{
  const raw=fixture();raw.allocations=[];
  assert.equal(projectFleetRepairMileage(grant,raw).fleet.kopecksPer1000Km,0);
});
test('foreign payer, vehicle and historical ownership are rejected',()=>{
  for(const field of ['payerId','vehicleId','ownershipEpoch'] as const){
    const raw=fixture();raw.allocations[0][field]=other;
    assert.throws(()=>projectFleetRepairMileage(grant,raw),/invalid_repair_mileage_evidence/);
    const vehicle=fixture();vehicle.vehicles[0][field]=other;
    assert.throws(()=>projectFleetRepairMileage(grant,vehicle),/invalid_repair_mileage_evidence/);
  }
});
test('duplicates, unreconciled future lines, and non-repair rows are rejected',()=>{
  const duplicate=fixture();duplicate.allocations.push({...duplicate.allocations[0]});
  assert.throws(()=>projectFleetRepairMileage(grant,duplicate));
  const future=fixture();future.allocations[0].reconciledAt='2026-12-02T00:00:00.000Z';
  assert.throws(()=>projectFleetRepairMileage(grant,future));
  const wrong=fixture();
  assert.throws(()=>projectFleetRepairMileage(grant,{...wrong,allocations:[{...wrong.allocations[0],purpose:'tow'}]}));
});
test('unverified or impossible period and unsafe money are rejected',()=>{
  const raw=fixture();raw.allocations[0].netKopecks='9999999999999999';
  assert.throws(()=>projectFleetRepairMileage(grant,raw));
  const wrong=fixture();wrong.vehicles[0].from=to;
  assert.throws(()=>projectFleetRepairMileage(grant,wrong));
  assert.throws(()=>projectFleetRepairMileage({...grant,asOf:from},fixture()));
});
test('reset odometer excluded even when source claims complete evidence',()=>{
  const raw=fixture();raw.vehicles[0].end!.continuityId='odo-2';
  const report=projectFleetRepairMileage(grant,raw);
  assert.ok(report.rows[0].reasons.includes('odometer_discontinuity'));
  assert.equal(report.fleet.kopecksPer1000Km,null);
});
