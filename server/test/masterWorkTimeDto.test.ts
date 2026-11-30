import test from 'node:test';
import assert from 'node:assert/strict';
import { masterWorkTimeDto } from '../src/services/masterWorkTimeDto.ts';
import { summarizeMasterWorkTime, type WorkObservation, type WorkOrderScope } from '../src/services/masterWorkTime.ts';
import type { readMasterWorkTime } from '../src/services/masterWorkTimeRead.ts';

const minute=60_000, fromMs=Date.UTC(2026,10,29,21),toMs=fromMs+24*60*minute;
function source(orders:WorkOrderScope[],observations:WorkObservation[],enabled=true):Awaited<ReturnType<typeof readMasterWorkTime>> {
  const onsite=enabled?'voluntary_partial':'unavailable';
  return {fromDate:'2026-11-30',untilDate:'2026-12-01',timeZone:'Europe/Moscow',
    scope:'current_assigned_roadside_orders',historyCoverage:'current_assignment_only',
    availability:{road:'partial',diagnosis:onsite,repair:onsite,waiting_parts:onsite},
    onsiteCoverage:enabled?{arrivedOrders:0,ordersWithOnsiteReports:0,rejectedOnsiteReports:0}:null,
    totals:summarizeMasterWorkTime({fromMs,toMs,orders,observations})};
}
const obs=(orderId:string,phase:WorkObservation['phase'],start:number,end:number):WorkObservation=>
  ({orderId,phase,startMs:fromMs+start*minute,endMs:fromMs+end*minute,evidence:phase==='road'?'confirmed_event':'master_report'});

test('disabled onsite phases and missing road are not zero hours',()=>{
  const d=masterWorkTimeDto(source([{orderId:'a',expectedPhases:['road']}],[],false));
  assert.equal(d.activeObservedMs,null);
  assert.equal(d.phases[0].state,'no_usable_evidence');
  assert.equal(d.phases[0].ordersWithoutUsableEvidence,1);
  assert.equal(d.phases[1].state,'unavailable');
  assert.equal(d.phases[1].expectedOrders,null);
  assert.equal(d.waitingObservedMs,null);
});
test('road and voluntary evidence remain distinct and waiting excluded from active',()=>{
  const d=masterWorkTimeDto(source([{orderId:'a',expectedPhases:['road','diagnosis','waiting_parts']}],
    [obs('a','road',0,10),obs('a','diagnosis',10,20),obs('a','waiting_parts',20,30)]));
  assert.equal(d.activeObservedMs,20*minute);
  assert.equal(d.waitingObservedMs,10*minute);
  assert.equal(d.allObservedMs,30*minute);
  assert.equal(d.phases[0].eventMs,10*minute);
  assert.equal(d.phases[1].reportedMs,10*minute);
  assert.equal(d.phases[2].durationMs,null);
  assert.equal(d.coverage,'partial');
});
test('conflict-only observations never appear as zero worked hours',()=>{
  const d=masterWorkTimeDto(source([{orderId:'a',expectedPhases:['road']},{orderId:'b',expectedPhases:['road']}],
    [obs('a','road',0,10),obs('b','road',0,10)]));
  assert.equal(d.conflictMs,10*minute);
  assert.equal(d.activeObservedMs,null);
  assert.equal(d.phases[0].durationMs,null);
  assert.equal(d.phases[0].ordersWithoutUsableEvidence,2);
});
test('inconsistent source totals fail closed',()=>{
  const s=source([],[]);
  s.totals.totalMs=minute;
  assert.throws(()=>masterWorkTimeDto(s),/inconsistent work-time summary/);
});
