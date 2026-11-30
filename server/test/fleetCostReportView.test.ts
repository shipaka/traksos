import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeCostReport,formatCostKopecks,validCostRequest,type CostRequest} from '../../web/src/screens/fleetCostReportView.ts';

const owner='00000000-0000-4000-8000-000000000001';
const vehicle='00000000-0000-4000-8000-000000000002';
const foreign='00000000-0000-4000-8000-000000000003';
const request:CostRequest={vehicleIds:[vehicle],periods:[
  {from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}]};
function fixture(){
  const detail=(operationId:string,amountKopecks:string)=>({operationId,amountKopecks,
    source:'ledger_entries',payerId:owner,vehicleId:vehicle,category:'order_payment',kind:'actual',date:'2026-10-02'});
  return {distance:null,rejectedRows:0,conflictingOperations:0,periods:request.periods.map((p,i)=>({
    period:{...p,actualCoverage:'partial',outstandingCoverage:'unavailable'},
    coverage:{actual:'partial',outstanding:'unavailable'},
    vehicles:[{vehicleId:vehicle,actualObservedKopecks:i?'0':'1000',actualTotalKopecks:null,
      outstandingObservedKopecks:'0',outstandingTotalKopecks:null,breakdown:i?[]:[{
        category:'order_payment',actualObservedKopecks:'1000',actualTotalKopecks:null,
        outstandingObservedKopecks:'0',outstandingTotalKopecks:null,
        details:[detail('1','1200'),detail('2','-200')]}]}]}))};
}
test('partial ledger report retains exact signed postings, no inferred zero totals',()=>{
  const parsed=decodeCostReport(fixture(),request,owner);
  assert.ok(parsed);
  assert.equal(parsed.periods[0].vehicles[0].observedKopecks,'1000');
  assert.deepEqual(parsed.periods[0].vehicles[0].movements.map(m=>m.amountKopecks),['1200','-200']);
  assert.deepEqual(parsed.periods[1].vehicles[0].movements,[]);
  assert.equal(formatCostKopecks('-200'),'−2,00 ₽');
  assert.equal(formatCostKopecks('9007199254740993123'),'90 071 992 547 409 931,23 ₽');
});
test('rejects mismatched owner, vehicles, windows, duplicates and unreconciled sources',()=>{
  const mutations:Array<(v:any)=>void>=[
    v=>v.periods[0].vehicles[0].breakdown[0].details[0].payerId=foreign,
    v=>v.periods[0].vehicles[0].vehicleId=foreign,
    v=>v.periods[0].period.from='2026-09-30',
    v=>v.periods[0].vehicles[0].breakdown[0].details[0].date='2026-10-08',
    v=>v.periods[0].vehicles[0].breakdown[0].details[1].operationId='1',
    v=>v.periods[0].vehicles[0].breakdown[0].details[0].source='service_payment_events',
    v=>v.periods[0].vehicles[0].actualObservedKopecks='999',
    v=>v.periods[0].vehicles[0].actualTotalKopecks='1000',
    v=>v.periods[0].coverage.actual='complete',
    v=>v.rejectedRows=1,
    v=>v.distance={periods:[]}
  ];
  for(const mutate of mutations){const raw=fixture();mutate(raw);assert.equal(decodeCostReport(raw,request,owner),null);}
});
test('selection validates live allowed vehicles and equal non-overlapping real calendar periods',()=>{
  assert.equal(validCostRequest(request,[vehicle]),true);
  assert.equal(validCostRequest(request,[foreign]),false);
  assert.equal(validCostRequest({...request,vehicleIds:[vehicle,vehicle]},[vehicle]),false);
  assert.equal(validCostRequest({...request,periods:[{from:'2026-02-30',toExclusive:'2026-03-07'},request.periods[1]]},[vehicle]),false);
  assert.equal(validCostRequest({...request,periods:[request.periods[0],{from:'2026-10-04',toExclusive:'2026-10-11'}]},[vehicle]),false);
});
