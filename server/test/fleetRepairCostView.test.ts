import assert from 'node:assert/strict';
import test from 'node:test';
import {compareFleetRepairCosts,type RepairEvidence} from '../src/domain/fleetRepairCostComparison.ts';
import {buildRepairCostRequest,decodeRepairCostView,formatRepairKopecks,formatRepairMean,
  validRepairCostOptions,type RepairCostOption} from '../../web/src/screens/fleetRepairCostView.ts';

const option:RepairCostOption={cohortKey:'approved',label:'Тормоза — тягачи',workScopeId:'brakes',vehicleClassId:'truck',minimumSample:1};
const now=Date.parse('2026-12-01T10:00:00Z');
const request=buildRepairCostRequest([option],'approved','2026-11-01','2026-11-30',now)!;
const ownerId='org';
function row(mode:'internal'|'external',id:string,kopecks:string):RepairEvidence{
  return {organizationId:ownerId,vehicleId:'v',repairId:id,mode,workScopeId:'brakes',vehicleClassId:'truck',
    finishedAtMs:request.fromMs,confirmationAtMs:request.toMs,
    costs:{labor:{coverage:'complete',allocations:[{canonicalLineId:id,kopecks}]},
      materials:{coverage:'complete',allocations:[]},downtime:{coverage:'complete',allocations:[]},other:{coverage:'complete',allocations:[]}}};
}
function response(rows:RepairEvidence[]=[row('internal','i','100'),row('external','e','201')]){
  return {cohortKey:'approved',report:compareFleetRepairCosts({organizationId:ownerId,workScopeId:'brakes',
    vehicleClassId:'truck',period:{fromMs:request.fromMs,toMs:request.toMs},asOfMs:now,minimumSample:1,
    coverage:{internal:'complete',external:'complete'},repairs:rows})};
}
test('Moscow inclusive days, invalid dates and future/current unfinished days',()=>{
  assert.equal(request.fromMs,Date.parse('2026-10-31T21:00:00Z'));
  assert.equal(request.toMs,Date.parse('2026-11-30T21:00:00Z'));
  for(const [a,b] of [['2026-02-30','2026-03-01'],['2026-12-01','2026-12-01'],
    ['2025-01-01','2026-11-30'],['2026-11-30','2026-11-01']])
    assert.equal(buildRepairCostRequest([option],'approved',a,b,now),null);
  assert.equal(buildRepairCostRequest([option],'foreign','2026-11-01','2026-11-30',now),null);
  assert.equal(validRepairCostOptions([option,option]),false);
});
test('canonical report renders exact means and difference',()=>{
  const x=decodeRepairCostView(response(),ownerId,option,request)!;
  assert.equal(x.comparisonStatus,'comparable');
  assert.equal(formatRepairMean(x.difference),'1,01 ₽');
  assert.equal(formatRepairKopecks(x.summaries[0].components[1].totalKopecks),'0,00 ₽');
  assert.equal(formatRepairKopecks('90071992547409930001'),'900\u00a0719\u00a0925\u00a0474\u00a0099\u00a0300,01 ₽');
  assert.equal(formatRepairMean({numerator:'-101',denominator:'2'}),'≈ −0,51 ₽');
});
test('wrong organization, cohort, period or policy fails closed',()=>{
  for(const x of [response(),response(),response(),response()].map((v,i)=>{
    if(i===0)v.report.organizationId='foreign';
    if(i===1)v.cohortKey='other';
    if(i===2)v.report.period.fromMs++;
    if(i===3)v.report.minimumSample++;
    return v;
  }))assert.equal(decodeRepairCostView(x,ownerId,option,request),null);
});
test('inconsistent category totals, counts, means or delta are rejected',()=>{
  const a=response();a.report.summaries[0].components[0].totalKopecks='101';
  const b=response();b.report.summaries[0].components[0].completeCount=0;
  const c=response();c.report.summaries[0].averageKopecks!.numerator='200';
  const d=response();d.report.difference!.numerator='0';
  for(const x of [a,b,c,d])assert.equal(decodeRepairCostView(x,ownerId,option,request),null);
});
test('incomplete and insufficient samples never become valid comparison',()=>{
  const r=row('internal','i','100');r.costs={...r.costs,labor:{coverage:'unavailable',allocations:[]}};
  const x=decodeRepairCostView(response([r,row('external','e','201')]),ownerId,option,request)!;
  assert.equal(x.comparisonStatus,'incomplete_evidence');
  assert.equal(x.difference,null);
  assert.equal(formatRepairKopecks(x.summaries[0].components[0].observedKopecks),'Нет подтверждённой суммы');
  const empty=decodeRepairCostView(response([]),ownerId,option,request)!;
  assert.equal(empty.comparisonStatus,'insufficient_sample');
  assert.equal(empty.summaries[0].totalKopecks,null);
});
