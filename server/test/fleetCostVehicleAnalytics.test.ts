import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeCostReport,type CostRequest,type CostReport} from '../../web/src/screens/fleetCostReportView.ts';
import {decodeCostDistance,observedRateKopecks,sortObservedVehicles,observedVehicleMetrics,observedRateDelta,formatVerifiedKilometres} from '../../web/src/screens/fleetCostVehicleAnalytics.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),a=id(2),b=id(3),c=id(4);
const request:CostRequest={vehicleIds:[a,b,c],periods:[{from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}]};
const distance={rejectedRows:0,conflictingDistances:0,periods:request.periods.map(p=>({...p,vehicles:[
  {vehicleId:a,distanceMetres:'10000',actualKopecksPerKm:null},{vehicleId:b,distanceMetres:'1000',actualKopecksPerKm:null},
  {vehicleId:c,distanceMetres:'1000',actualKopecksPerKm:null}]}))};
function fixture(){
  return {distance,rejectedRows:0,conflictingOperations:0,periods:request.periods.map((p,i)=>({
    period:{...p,actualCoverage:'partial',outstandingCoverage:'unavailable'},coverage:{actual:'partial',outstanding:'unavailable'},
    vehicles:request.vehicleIds.map((vehicleId,j)=>{
      const amount=j===0?(i===0?'10000':'12000'):j===1?'2000':'0';
      return {vehicleId,actualObservedKopecks:amount,actualTotalKopecks:null,outstandingObservedKopecks:'0',outstandingTotalKopecks:null,
        breakdown:j===2?[]:[{category:'order_payment',actualObservedKopecks:amount,actualTotalKopecks:null,outstandingObservedKopecks:'0',
          outstandingTotalKopecks:null,details:[{source:'ledger_entries',operationId:id(10+i*3+j),payerId:owner,vehicleId,
            category:'order_payment',date:p.from,kind:'actual',amountKopecks:amount}]}]};
    })
  }))};
}
test('exact verified distance augments legacy partial report, not total cost',()=>{
  const report=decodeCostReport(fixture(),request,owner);assert.ok(report);
  assert.equal(observedVehicleMetrics(report!,1,a).observedKopecksPerKm,'1200');
  assert.equal(observedRateDelta(report!,a),'200');
  assert.equal(observedVehicleMetrics(report!,1,c).observedKopecksPerKm,null);
});
test('sort signed observed costs and per km independently; no unknown zeros',()=>{
  const report=decodeCostReport(fixture(),request,owner)!;
  assert.deepEqual(sortObservedVehicles(report,1,'observedKopecks').rows.map(r=>r.vehicleId),[a,b]);
  assert.deepEqual(sortObservedVehicles(report,1,'observedKopecksPerKm').rows.map(r=>r.vehicleId),[b,a]);
  assert.deepEqual(sortObservedVehicles(report,1,'observedKopecks').unavailable,[c]);
});
test('foreign distance, wrong period, conflicts or full cost claim fail closed',()=>{
  for(const raw of [{...distance,conflictingDistances:1},{...distance,rejectedRows:1},
    {...distance,periods:[{...distance.periods[0],from:'2026-09-01'},distance.periods[1]]},
    {...distance,periods:[{...distance.periods[0],vehicles:[{...distance.periods[0].vehicles[0],vehicleId:id(99)},...distance.periods[0].vehicles.slice(1)]},distance.periods[1]]},
    {...distance,periods:[{...distance.periods[0],vehicles:[{...distance.periods[0].vehicles[0],actualKopecksPerKm:'1'},...distance.periods[0].vehicles.slice(1)]},distance.periods[1]]}]){
    assert.equal(decodeCostDistance(raw,request),null);
    assert.equal(decodeCostReport({...fixture(),distance:raw},request,owner),null);
  }
});
test('precise signed kopecks, zero and unknown distance, legacy response',()=>{
  assert.equal(observedRateKopecks('-1','2000'),'-1');
  assert.equal(observedRateKopecks('1','2000'),'1');
  assert.equal(observedRateKopecks('0','1000'),'0');
  assert.equal(observedRateKopecks('100','0'),null);
  assert.equal(observedRateKopecks('100',null),null);
  assert.equal(formatVerifiedKilometres('1234567'),'1 234,567 км');
  const report=decodeCostReport({...fixture(),distance:null},request,owner)!;
  assert.equal(observedVehicleMetrics(report,0,a).observedKopecksPerKm,null);
  assert.equal(sortObservedVehicles(report,0,'observedKopecksPerKm').rows.length,0);
});
