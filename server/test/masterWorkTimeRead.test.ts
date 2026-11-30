import test from 'node:test';
import assert from 'node:assert/strict';
import { currentRoadObservation,workPeriod,type RoadEvent,type RoadOrder } from '../src/services/masterWorkTimeRead.ts';
import { registerMasterWorkTimeRoutes } from '../src/http/masterWorkTimeRoutes.ts';
import { Router } from '../src/http/router.ts';
import type { Db } from '../src/db/index.ts';

const actor='master-a';
const order:RoadOrder={orderId:'order-1',acceptedMs:100,departMs:200,arriveMs:400};
const e=(type:string,atMs:number,actorId:string|null=actor,assignedId:string|null=null):RoadEvent=>
  ({orderId:order.orderId,type,atMs,actorId,assignedId});
const accept=e('accepted',90,actor,actor);
const depart=e('depart',201),arrive=e('arrive',401);

test('direct assignment and chosen offer use verified assignee, not client actor',()=>{
  for(const first of [accept,e('offer_chosen',90,'customer',actor),e('offer_autopicked',90,null,actor)]){
    const value=currentRoadObservation(actor,order,[first,depart,arrive]);
    assert.deepEqual(value,{orderId:order.orderId,phase:'road',startMs:200,endMs:400,evidence:'confirmed_event'});
  }
});
test('latest assignment only, never join earlier or another performer transitions',()=>{
  const prior=[e('accepted',10,'other','other'),e('depart',20,'other'),e('performer_dropped',40,'other')];
  assert.equal(currentRoadObservation(actor,order,[...prior,accept,depart,arrive]).evidence,'confirmed_event');
  assert.equal(currentRoadObservation(actor,order,[...prior,accept,arrive]).evidence,'unknown');
  assert.equal(currentRoadObservation(actor,order,[accept,depart,e('arrive',401,'other')]).evidence,'unknown');
  assert.equal(currentRoadObservation(actor,order,[e('offer_chosen',90,'customer',null),depart,arrive]).evidence,'unknown');
});
test('missing, duplicate, delayed, reversed and cancelled travel stays unknown',()=>{
  for(const events of [[accept,depart],[accept,depart,depart,arrive],
      [accept,e('depart',450),arrive],[accept,arrive,depart],
      [accept,depart,e('cancelled',300,'customer'),arrive],
      [accept,depart,arrive,e('retry',500,'customer')]]){
    assert.equal(currentRoadObservation(actor,order,events).evidence,'unknown');
  }
  assert.equal(currentRoadObservation(actor,{...order,departMs:null},[accept,depart,arrive]).evidence,'unknown');
  assert.equal(currentRoadObservation(actor,order,[accept,depart,arrive,e('cancelled',500,'customer')]).evidence,'confirmed_event');
});
test('strict Moscow half-open calendar days',()=>{
  const p=workPeriod('2026-11-30','2026-12-01');
  assert.equal(new Date(p.fromMs).toISOString(),'2026-11-29T21:00:00.000Z');
  assert.equal(p.toMs-p.fromMs,86400000);
  for(const range of [['2026-02-30','2026-03-03'],['2026-11-30','2026-11-30'],['2025-01-01','2026-02-01']]){
    assert.throws(()=>workPeriod(range[0],range[1]));
  }
});
test('route is unmounted by default and rejects caller identity and duplicate dates',()=>{
  const router=new Router(), db={} as Db;
  const path='/api/performer/work-time/period';
  registerMasterWorkTimeRoutes(router,db);
  assert.equal(router.match('GET',path),null);
  registerMasterWorkTimeRoutes(router,db,true);
  const match=router.match('GET',path)!;
  assert.deepEqual(match.route.auth,['master']);
  for(const query of ['fromDate=2026-11-30&untilDate=2026-12-01&performerId=other',
    'fromDate=2026-11-30&fromDate=2026-11-29&untilDate=2026-12-01']){
    assert.throws(()=>match.route.handler({query:new URLSearchParams(query),user:{id:actor}}));
  }
});
