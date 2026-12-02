import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {createFleetLeaseCanonicalComposition,type FleetLeaseCanonicalOptions} from '../src/services/fleetLeaseCanonicalComposition.ts';

const actorId='10000000-0000-4000-8000-000000000001';
const paths=[['GET','/api/fleet/lease-calendar'],['GET','/api/fleet/lease-reminder-capability'],
  ['GET','/api/fleet/lease-reminder-preferences'],['POST','/api/fleet/lease-reminder-preferences']] as const;
function fixture(){
  let production=true,reads=0,legalReads=0;
  const sql:string[]=[];
  const one=async(s:string)=>{sql.push(s);return s.includes('from sessions')?{allowed:false}:{allowed:true,today:'2026-12-02',bucket:'29937600'};};
  const db={driver:'pg',one,tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    ++reads;
    return fn({one,query:async(s:string)=>{sql.push(s);return s.includes('fleet_lease_calendar_budget')?[{used:1}]:[];}} as unknown as Queryable);
  }} as unknown as Db;
  const router=new Router();
  const options:FleetLeaseCanonicalOptions={
    enabled:true,allowProduction:()=>production,allowCalendar:()=>true,allowPreferences:()=>true,
    calendarPolicy:{selectOwner:async()=>{++legalReads;return null;},allowPublication:async()=>false,
      verifiedDocuments:async()=>[]},
    preferenceVerifier:{current:async()=>{++legalReads;return false;}},
    budget:{key:Buffer.alloc(32,7),perActorPerMinute:4,globalPerMinute:8,
      preferenceReadPerActorPerMinute:2,preferenceWritePerActorPerMinute:1},
    intent:{key:Buffer.alloc(32,8),deploymentId:'test',ttlMs:3000,now:()=>1000000},
    capability:{key:Buffer.alloc(32,9),deploymentId:'test',ttlMs:3000,now:()=>1000}
  };
  const ctx={req:{headers:{authorization:'Bearer test-bearer'}},
    user:{id:actorId,status:'active',owner_id:null,roles:['client']},
    query:new URLSearchParams(),rawBody:'',body:{}} as unknown as Ctx;
  return {db,options,router,ctx,sql,reads:()=>reads,legalReads:()=>legalReads,deny:()=>{production=false;}};
}
test('default-off and incomplete canonical provider cannot create a module',()=>{
  const f=fixture();
  assert.equal(createFleetLeaseCanonicalComposition(f.db),null);
  assert.throws(()=>createFleetLeaseCanonicalComposition(f.db,{...f.options,preferenceVerifier:{} as never}));
  assert.equal(f.reads(),0);
});
test('existing router receives all four real authenticated routes only on explicit mount',async()=>{
  const f=fixture(),m=createFleetLeaseCanonicalComposition(f.db,f.options)!;
  assert.equal(m.status().mounted,false);assert.equal(f.reads(),0);
  assert.equal(await m.startReminder(),false);
  for(const [method,path] of paths)assert.equal(f.router.match(method,path),null);
  m.mount(f.router);
  for(const [method,path] of paths)assert.equal(f.router.match(method,path)?.route.auth,true);
  assert.equal(m.status().mounted,true);assert.throws(()=>m.mount(f.router));
  assert.equal(f.reads(),0);assert.equal(await m.startReminder(),false);
});
test('existing route collision aborts the mount without adding other routes',()=>{
  const f=fixture(),m=createFleetLeaseCanonicalComposition(f.db,f.options)!;
  f.router.get(paths[1][1],true,()=>null);
  assert.throws(()=>m.mount(f.router),/collision/);
  assert.equal(m.status().mounted,false);
  for(const [method,path] of [paths[0],paths[2],paths[3]])assert.equal(f.router.match(method,path),null);
  assert.throws(()=>m.mount(f.router));
});
test('production gate and shutdown deny the actual capability handler before SQL',async()=>{
  for(const action of ['deny','shutdown'] as const){
    const f=fixture(),m=createFleetLeaseCanonicalComposition(f.db,f.options)!;m.mount(f.router);
    if(action==='deny')f.deny();else await m.shutdown();
    await assert.rejects(f.router.match('GET',paths[1][1])!.route.handler(f.ctx),{status:403});
    assert.equal(f.reads(),0);assert.equal(f.sql.length,0);assert.equal(f.legalReads(),0);
  }
});
test('canonical session rejection prevents preference grant discovery',async()=>{
  const f=fixture(),m=createFleetLeaseCanonicalComposition(f.db,f.options)!;m.mount(f.router);
  await assert.rejects(f.router.match('GET',paths[1][1])!.route.handler(f.ctx));
  assert.ok(f.sql.some(s=>s.includes('from sessions')));
  assert.equal(f.sql.some(s=>s.includes('from fleet_lease_preference_grants')),false);
  assert.equal(f.legalReads(),0);
});
test('shutdown before mount permanently closes this composition',async()=>{
  const f=fixture(),m=createFleetLeaseCanonicalComposition(f.db,f.options)!;
  await m.shutdown();assert.equal(m.status().closed,true);
  assert.throws(()=>m.mount(f.router));assert.equal(await m.startReminder(),false);
  assert.equal(f.reads(),0);
});
