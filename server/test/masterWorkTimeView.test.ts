import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeWorkTime,workTimeQuery,moscowDate,durationLabel,readWorkTimeCapability} from '../../web/src/screens/masterWorkTimeView.ts';
import {registerMasterWorkTimeCapability} from '../src/http/masterWorkTimeCapability.ts';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';

const q=workTimeQuery('2026-11-30','2026-11-30','2026-11-30')!;
const minute=60_000;
function fixture(){
  return {presentation:{version:1,fromDate:q.fromDate,untilDate:q.untilDate,timeZone:'Europe/Moscow',
    scope:'current_assigned_roadside_orders',historyCoverage:'current_assignment_only',coverage:'partial',
    use:'personal_analytics_only',activeObservedMs:minute,waitingObservedMs:null,allObservedMs:minute,
    conflictMs:0,unclassifiedPeriodMs:q.periodMs-minute,incompleteObservations:1,excludedEstimates:0,onsiteCoverage:null,
    phases:[{phase:'road',state:'observed_partial',durationMs:minute,eventMs:minute,reportedMs:0,
      expectedOrders:2,ordersWithUsableEvidence:1,ordersWithoutUsableEvidence:1,denominator:'scoped_road_orders'},
      ...['diagnosis','repair','waiting_parts'].map(phase=>({phase,state:'unavailable',durationMs:null,eventMs:null,
        reportedMs:null,expectedOrders:null,ordersWithUsableEvidence:null,ordersWithoutUsableEvidence:null,
        denominator:'orders_with_voluntary_observations'}))]}};
}
test('Moscow inclusive dates map to strict exclusive date; rejects invalid or future',()=>{
  assert.equal(q.untilDate,'2026-12-01');
  assert.equal(moscowDate(new Date('2026-11-29T22:00:00Z')),'2026-11-30');
  assert.equal(workTimeQuery('2026-02-30','2026-03-01','2026-11-30'),null);
  assert.equal(workTimeQuery('2024-01-01','2026-11-30','2026-11-30'),null);
  assert.equal(workTimeQuery('2026-11-30','2026-12-01','2026-11-30'),null);
});
test('accepts versioned road evidence and distinguishes missing from zero',()=>{
  const v=decodeWorkTime(fixture(),q)!;
  assert.equal(v.activeObservedMs,minute);
  assert.equal(v.phases[1].durationMs,null);
  assert.equal(durationLabel(null),'Нет данных');
  assert.equal(durationLabel(1),'Менее минуты');
  assert.equal(durationLabel(61*minute),'1 ч 1 мин');
});
test('rejects mismatched period, duplicate phases, zero fabricated facts and arithmetic conflict',()=>{
  for(const mutate of [
    (f:ReturnType<typeof fixture>)=>{f.presentation.fromDate='2026-11-29';},
    (f:ReturnType<typeof fixture>)=>{f.presentation.phases[1].phase='road';},
    (f:ReturnType<typeof fixture>)=>{f.presentation.phases[0].durationMs=0;},
    (f:ReturnType<typeof fixture>)=>{f.presentation.conflictMs=minute;},
    (f:ReturnType<typeof fixture>)=>{f.presentation.phases[0].reportedMs=minute;},
  ]){
    const f=fixture();mutate(f);assert.equal(decodeWorkTime(f,q),null);
  }
  assert.equal(decodeWorkTime({totals:{}},q),null);
});
test('capability requires exact positive version and default-off server',async()=>{
  for(const value of [null,{}, {version:1,enabled:false},{version:2,enabled:true},{version:1,enabled:'true'}])
    assert.equal(readWorkTimeCapability(value),false);
  assert.equal(readWorkTimeCapability({version:1,enabled:true}),true);
  const r=new Router();
  registerMasterWorkTimeCapability(r,{} as Db);
  const match=r.match('GET','/api/performer/work-time/capability')!;
  assert.deepEqual(match.route.auth,['master']);
  assert.deepEqual(await match.route.handler({query:new URLSearchParams()}),{version:1,enabled:false});
});
