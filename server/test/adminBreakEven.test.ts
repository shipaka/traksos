import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import type { AuthUser } from '../src/http/router.ts';
import { AdminBreakEvenService, forecastRequest, type ForecastRequest } from '../src/services/adminBreakEven.ts';
import { registerAdminBreakEven } from '../src/http/adminBreakEvenRoutes.ts';
import { Router } from '../src/http/router.ts';
const actor:AuthUser={id:'admin',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
const a={orders:1,ownRevenuePerOrderMinor:100,variableCostPerOrderMinor:25};
function input():ForecastRequest{return {forecastDays:30,fixedCostsMinor:100,assumptions:{low:a,base:a,high:a},
  observationPeriod:{from:'2026-10-01',toExclusive:'2026-11-01'}};}
function fixture(allowed=true) {
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={
    async one<T>(sql:string,params?:unknown[]) {calls.push({sql,params});return (allowed?{id:'admin'}:null) as T|null;},
    async query<T>(sql:string,params?:unknown[]) {calls.push({sql,params});return [{kind:'fee',amountMinor:'9007199254740999',count:'2'}] as T[];}
  };
  const db:Db={...q,driver:'pg',tx:fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {calls,service:new AdminBreakEvenService(db,()=>new Date('2026-11-30T12:00:00Z'))};
}
test('observations stay exact and cannot become confirmed profit or forecast inputs',async()=>{
  const {calls,service}=fixture();
  const r=await service.calculate(actor,input());
  assert.equal(r.forecast.historical,null);
  assert.equal(r.forecast.scenarios.base.projectedResultMinor,'-25');
  assert.equal(r.observation?.postings?.[0].amountMinor,'9007199254740999');
  assert.equal(r.observation?.confirmedPeriodResultMinor,null);
  assert.match(calls[0].sql,/admin_preview_until is null/);
  assert.match(calls[0].sql,/for share/);
  assert.match(calls[1].sql,/account='platform'/);
  assert.deepEqual(calls[1].params,['2026-10-01','2026-11-01']);
});
test('revoked or preview access fails before any ledger query',async()=>{
  const {calls,service}=fixture(false);
  await assert.rejects(service.calculate(actor,input()),{status:403});
  assert.equal(calls.length,1);
  await assert.rejects(service.calculate({...actor,roles:['client']},input()),{status:403});
  assert.equal(calls.length,1);
});
test('optional ledger observations never run unless requested',async()=>{
  const {calls,service}=fixture();
  const x=input();delete x.observationPeriod;
  assert.equal((await service.calculate(actor,x)).observation,null);
  assert.equal(calls.length,1);
});
test('reject invalid, future or open periods before ledger reads',async()=>{
  for(const period of [{from:'2026-02-30',toExclusive:'2026-03-10'},
    {from:'2025-01-01',toExclusive:'2026-11-01'},{from:'2026-11-01',toExclusive:'2026-12-01'}]){
    const {calls,service}=fixture();
    await assert.rejects(service.calculate(actor,{...input(),observationPeriod:period}),{status:400});
    assert.equal(calls.length,1);
  }
});
test('route is restricted and input schema forbids injected actual financial data',()=>{
  const {service}=fixture(),r=new Router();
  registerAdminBreakEven(r,service);
  assert.deepEqual(r.match('POST','/api/admin/finance/break-even')?.route.auth,['admin']);
  assert.equal(r.match('GET','/api/admin/finance/break-even'),null);
  assert.equal(forecastRequest.safeParse({...input(),historical:{ownRevenueMinor:100}}).success,false);
  assert.equal(forecastRequest.safeParse({...input(),fixedCostsMinor:0.1}).success,false);
});
