import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeMileageReport,mileageDelta,mileageRequestKey,formatMileageMoney,type MileageRequest} from '../../web/src/screens/fleetRepairMileageView.ts';
const owner='00000000-0000-4000-8000-000000000001';
const vehicle='00000000-0000-4000-8000-000000000002';
const other='00000000-0000-4000-8000-000000000003';
const req:MileageRequest={vehicleIds:[vehicle],periods:[{from:'2026-10-01',toExclusive:'2026-10-31'},
  {from:'2026-11-01',toExclusive:'2026-12-01'}]};
const asOf='2026-12-01T10:00:00.000Z';
const utc=(s:string)=>new Date(s+'T00:00:00+03:00').toISOString();
function fixture(){return {ownerId:owner,asOf,currency:'RUB',periods:req.periods.map((calendar,i)=>{
  const cost=100000*(i+1);
  return {calendar:{...calendar},report:{currency:'RUB',asOf,period:{from:utc(calendar.from),to:utc(calendar.toExclusive)},
    rows:[{vehicleId:vehicle,distanceKm:1000,repairCostKopecks:cost,kopecksPer1000Km:cost,included:true,reasons:[] as string[]}],
    sourceCoverage:[{vehicleId:vehicle,distance:'complete',expenses:'complete'}],
    fleet:{selectedCount:1,includedCount:1,excludedCount:0,complete:true,includedCostKopecks:cost,includedDistanceKm:1000,kopecksPer1000Km:cost}}};
})};}
test('exact scope and full comparable periods yield delta',()=>{
  const v=decodeMileageReport(fixture(),req,owner);assert.ok(v);
  assert.equal(mileageDelta(v),100000);assert.equal(formatMileageMoney(100005),'1 000,05 ₽');
});
test('foreign owner or vehicle or wrong date fails closed',()=>{
  assert.equal(decodeMileageReport(fixture(),req,other),null);
  const a=fixture();a.periods[0].report.rows[0].vehicleId=other;
  assert.equal(decodeMileageReport(a,req,owner),null);
  const b=fixture();b.periods[0].report.period.from=asOf;
  assert.equal(decodeMileageReport(b,req,owner),null);
});
test('invalid aggregate and wrong rate rejected',()=>{
  const a=fixture();a.periods[0].report.fleet.includedCostKopecks++;
  assert.equal(decodeMileageReport(a,req,owner),null);
  const b=fixture();b.periods[0].report.rows[0].kopecksPer1000Km++;
  assert.equal(decodeMileageReport(b,req,owner),null);
});
test('partial coverage cannot be promoted to numeric cost',()=>{
  const a=fixture();a.periods[0].report.sourceCoverage[0].expenses='partial';
  assert.equal(decodeMileageReport(a,req,owner),null);
});
test('no measured cost produces no delta and not zero',()=>{
  const a=fixture();
  const raw=a.periods[0].report;
  const changed={...a,periods:[{...a.periods[0],report:{...raw,
    rows:[{...raw.rows[0],repairCostKopecks:null,kopecksPer1000Km:null,included:false,reasons:['incomplete_expenses']}],
    sourceCoverage:[{vehicleId:vehicle,distance:'complete',expenses:'partial'}],
    fleet:{...raw.fleet,includedCount:0,excludedCount:1,complete:false,includedCostKopecks:0,includedDistanceKm:0,kopecksPer1000Km:null}}},a.periods[1]]};
  const v=decodeMileageReport(changed,req,owner);assert.ok(v);
  assert.equal(v.periods[0].kopecksPer1000Km,null);assert.equal(mileageDelta(v),null);
});
test('session request key is stable across order and changes with period',()=>{
  const a={...req,vehicleIds:[vehicle,other]};
  assert.equal(mileageRequestKey(a),mileageRequestKey({...a,vehicleIds:[other,vehicle]}));
  assert.notEqual(mileageRequestKey(a),mileageRequestKey(req));
});
