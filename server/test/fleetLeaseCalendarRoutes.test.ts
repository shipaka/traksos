import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerFleetLeaseCalendarRoutes as register,type LeaseCalendarRouteOptions} from '../src/http/fleetLeaseCalendarRoutes.ts';
import type {LeaseCalendarAuthority} from '../src/services/fleetLeaseCalendar.ts';

const actorId='10000000-0000-4000-8000-000000000001';
const vehicleId='10000000-0000-4000-8000-000000000002';
const sessionHash=createHash('sha256').update('test-bearer').digest('hex');
const path='/api/fleet/lease-calendar';
function ctx(query='from=2026-12-01&to=2026-12-07'){
  return {req:{headers:{authorization:'Bearer test-bearer'}},user:{id:actorId,phone:'',name:null,
    status:'active',owner_id:null,roles:['client']},query:new URLSearchParams(query),rawBody:'',body:{}} as unknown as Ctx;
}
function fixture(opts:{allowed?:boolean;budget?:boolean;revoke?:boolean;stale?:boolean;driver?:'pg'|'mini'}={}){
  const events:string[]=[];let checks=0;
  const q={query:async()=>[],one:async(sql:string,params:unknown[])=>{
    assert.match(sql,/delete_requested_at is null/);
    assert.deepEqual(params,[sessionHash,actorId]);events.push('live');
    return {allowed:!(opts.revoke&&++checks>=5),today:'2026-12-01'};
  }} as unknown as Queryable;
  const db={...q,driver:opts.driver??'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const authority:LeaseCalendarAuthority={
    read:async(_q,caller)=>{assert.deepEqual(caller,{actorId,sessionHash});events.push('read');
      return {scope:{organizationId:'org-a',authorityEpoch:'epoch-a',snapshotRevision:'rev-a'},
        coverage:'complete',revisions:[{organizationId:'org-a',authorityEpoch:'epoch-a',contractId:'contract-a',
          vehicleId,kind:'leasing',revision:1,state:'confirmed',endOn:'2026-12-02'}]};},
    stillCurrent:async()=>{events.push('fence');return !opts.stale;}
  };
  const options:LeaseCalendarRouteOptions={enabled:true,allowProductionRead:()=>opts.allowed!==false,
    authority,budget:{consume:async(id,op)=>{assert.equal(id,actorId);assert.equal(op,'lease-calendar-read');
      events.push('budget');return opts.budget!==false;}}};
  const router=new Router();
  return {db,options,router,events,mount:()=>register(router,db,options),
    call:async(c=ctx())=>router.match('GET',path)!.route.handler(c)};
}
test('default off and missing dependency never mount a route',()=>{
  const m=fixture();register(m.router,m.db);assert.equal(m.router.match('GET',path),null);
  assert.throws(()=>register(m.router,m.db,{enabled:true}),/dependencies/);
  assert.equal(m.router.match('GET',path),null);
  const mini=fixture({driver:'mini'});assert.throws(mini.mount,/dependencies/);
});
test('exact authenticated owner reads redacted existing projection',async()=>{
  const m=fixture();m.mount();const result=await m.call();
  assert.ok(result&&typeof result==='object'&&'status' in result&&'items' in result&&Array.isArray(result.items));
  assert.equal(result.status,'complete');assert.equal(result.items.length,1);
  assert.equal(result.items[0].vehicle_id,vehicleId);
  assert.doesNotMatch(JSON.stringify(result),/contract-a|org-a|epoch-a|rev-a|test-bearer/);
  assert.deepEqual(m.events,['live','budget','live','read','fence','live','fence','live','live']);
});
test('invalid range or extra and duplicate query fields never reach source',async()=>{
  const m=fixture();m.mount();
  for(const query of ['from=2026-12-01','from=2026-02-30&to=2026-03-01',
    'from=2026-12-07&to=2026-12-01','from=2026-01-01&to=2026-03-04',
    'from=2026-12-01&to=2026-12-07&actorId=other',
    'from=2026-12-01&to=2026-12-07&to=2026-12-08']){
    await assert.rejects(m.call(ctx(query)),{status:400});
  }
  assert.equal(m.events.length,0);
});
test('body, unauthenticated, driver or admin actor cannot read',async()=>{
  const m=fixture();m.mount();
  const body=ctx();body.rawBody='{"organizationId":"other"}';
  await assert.rejects(m.call(body),{status:400});
  for(const roles of [['driver'],['client','driver'],['client','admin'],['client','moderator']]){
    const c=ctx();c.user!.roles=roles;await assert.rejects(m.call(c),{status:403});
  }
  const missing=ctx();missing.req.headers.authorization=undefined;
  await assert.rejects(m.call(missing),{status:403});
  assert.equal(m.events.length,0);
});
test('sandbox or durable budget denial does not read contracts',async()=>{
  const off=fixture({allowed:false});off.mount();
  await assert.rejects(off.call(),{status:403});assert.deepEqual(off.events,[]);
  const limited=fixture({budget:false});limited.mount();
  await assert.rejects(limited.call(),{status:429});assert.deepEqual(limited.events,['live','budget']);
});
test('scope invalidation returns unavailable, never confirmed empty',async()=>{
  const m=fixture({stale:true});m.mount();assert.deepEqual(await m.call(),
    {status:'unavailable',items:[],unknown:null,truncated:false});
});
test('session revocation before response prevents disclosure',async()=>{
  const m=fixture({revoke:true});m.mount();await assert.rejects(m.call(),{status:403});
});
