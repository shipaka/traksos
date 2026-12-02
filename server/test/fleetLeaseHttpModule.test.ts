import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerFleetLeaseHttpModule as register,type FleetLeaseHttpOptions} from '../src/http/fleetLeaseHttpModule.ts';

const calendar='/api/fleet/lease-calendar',prefs='/api/fleet/lease-reminder-preferences',cap='/api/fleet/lease-reminder-capability';
const actorId='10000000-0000-4000-8000-000000000001';
const org='10000000-0000-4000-8000-000000000002',member='10000000-0000-4000-8000-000000000003';
const vehicle='10000000-0000-4000-8000-000000000004';
type Row={organization_id:string;recipient_id:string;authority_epoch:string;revision:string;enabled:boolean;lead_days:number[]};
function fixture(){
  let production=true,calendarAllowed=true,preferencesAllowed=true,throwGate=false,authorized=true;
  let epoch='epoch-a',row:Row|null=null,ownerChecks=0;
  const counters=new Map<string,number>();
  const one=async()=>({allowed:true,today:'2026-12-02',bucket:'29937600'});
  const db={driver:'pg',one,tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const draft=new Map(counters);let pending=row;
    const q={one,query:async(sql:string,p:unknown[]=[])=>{
      if(sql.includes('fleet_lease_calendar_budget')){
        const k=JSON.stringify(p.slice(0,3)),used=(draft.get(k)??0)+1;
        if(used>Number(p[3]))return [];
        draft.set(k,used);return [{used}];
      }
      if(sql.startsWith('set '))return [];
      if(sql.includes('from vehicles')){assert.deepEqual(p,[actorId,[vehicle]]);return [{vehicle_id:vehicle}];}
      if(sql.includes('from users')||sql.includes('from sessions'))return [{actor_id:actorId}];
      if(sql.includes('fleet_lease_reminder_preferences')){
        if(sql.startsWith('select'))return pending?[pending]:[];
        assert.equal(p[0],org);assert.equal(p[1],actorId);
        pending={organization_id:String(p[0]),recipient_id:String(p[1]),authority_epoch:String(p[2]),
          revision:String(p[3]),enabled:Boolean(p[4]),lead_days:[...(p[5] as number[])]};
        return [pending];
      }
      throw Error('unexpected query');
    }} as unknown as Queryable;
    const out=await fn(q);counters.clear();for(const [k,v] of draft)counters.set(k,v);
    row=pending;return out;
  }} as unknown as Db;
  const router=new Router();
  const options:FleetLeaseHttpOptions={
    enabled:true,allowProduction:()=>{if(throwGate)throw Error('gate');return production;},
    calendar:{allow:()=>calendarAllowed,authority:{
      read:async()=>({scope:{organizationId:org,authorityEpoch:epoch,snapshotRevision:'rev-a'},coverage:'complete',revisions:[]}),
      stillCurrent:async()=>true
    }},
    preferences:{allow:()=>preferencesAllowed,boundary:{
      preflight:async()=>true,lockOrganization:async(_q,o,a)=>o===org&&a===actorId,
      membership:async()=>member
    },policy:{
      selectOrganization:async()=>org,
      lockScope:async()=>({organizationId:org,authorityEpoch:epoch,recipientId:actorId,grantRevision:'grant-a',
        vehicles:[{vehicleId:vehicle,vehicleEpoch:'v1'}]}),
      stillAuthorized:async(_q,_c,g)=>{++ownerChecks;return authorized&&g.authorityEpoch===epoch;}
    }},
    budget:{key:Buffer.alloc(32,7),perActorPerMinute:4,globalPerMinute:8,
      preferenceReadPerActorPerMinute:2,preferenceWritePerActorPerMinute:1},
    intent:{key:Buffer.alloc(32,8),deploymentId:'test',ttlMs:3000,now:()=>1_000_000},
    capability:{key:Buffer.alloc(32,9),deploymentId:'test',ttlMs:3000,now:()=>1000}
  };
  const ctx=(query='',binding?:string,body?:unknown)=>({req:{headers:{authorization:'Bearer test-bearer',
    ...(binding?{'x-traksos-lease-binding':binding}:{})}},
    user:{id:actorId,status:'active',owner_id:null,roles:['client']},
    query:new URLSearchParams(query),rawBody:body===undefined?'':JSON.stringify(body),body:body??{}} as unknown as Ctx);
  return {db,router,options,counters,mount:()=>register(router,db,options),
    getCalendar:()=>router.match('GET',calendar)!.route.handler(ctx('from=2026-12-02&to=2026-12-03')),
    getCap:()=>router.match('GET',cap)!.route.handler(ctx()),
    getPrefs:(binding?:string)=>router.match('GET',prefs)!.route.handler(ctx('',binding)),
    postPrefs:(binding:string,body:unknown)=>router.match('POST',prefs)!.route.handler(ctx('',binding,body)),
    row:()=>row,checks:()=>ownerChecks,changeEpoch:()=>{epoch='epoch-b';},revoke:()=>{authorized=false;},
    disableCalendar:()=>{calendarAllowed=false;},disablePrefs:()=>{preferencesAllowed=false;},
    disableProduction:()=>{production=false;},breakGate:()=>{throwGate=true;}};
}
const binding=(c:{sessionEpoch:string;scopeEpoch:string})=>c.sessionEpoch+'.'+c.scopeEpoch;
function noRoutes(r:Router){
  for(const [method,path] of [['GET',calendar],['GET',cap],['GET',prefs],['POST',prefs]] as const)
    assert.equal(r.match(method,path),null);
}
test('default off registers nothing without requiring dependencies',()=>{
  const m=fixture();register(m.router,m.db);noRoutes(m.router);
});
test('all dependencies validated before any registrar mounts',()=>{
  for(const change of [
    (o:FleetLeaseHttpOptions)=>{o.preferences=undefined;},
    (o:FleetLeaseHttpOptions)=>{o.preferences!.policy=undefined as any;},
    (o:FleetLeaseHttpOptions)=>{o.budget!.preferenceWritePerActorPerMinute=5;},
    (o:FleetLeaseHttpOptions)=>{o.intent!.key=Buffer.from(o.budget!.key);},
    (o:FleetLeaseHttpOptions)=>{o.intent!.ttlMs=0;},
    (o:FleetLeaseHttpOptions)=>{o.capability=undefined;},
    (o:FleetLeaseHttpOptions)=>{o.capability!.ttlMs=30_001;},
    (o:FleetLeaseHttpOptions)=>{o.capability!.key=Buffer.from(o.budget!.key);},
    (o:FleetLeaseHttpOptions)=>{o.capability!.key=Buffer.from(o.intent!.key);},
    (o:FleetLeaseHttpOptions)=>{o.capability!.deploymentId='different';}
  ]){
    const m=fixture();change(m.options);assert.throws(m.mount);noRoutes(m.router);
  }
});
test('existing exact or parameter route collision prevents partial mount',()=>{
  const m=fixture();m.router.post('/api/fleet/:resource',true,()=>null);
  assert.throws(m.mount,/collision/);assert.equal(m.router.match('GET',calendar),null);
  assert.equal(m.router.match('GET',prefs),null);assert.equal(m.router.match('GET',cap),null);
  const n=fixture();n.mount();assert.throws(n.mount,/collision/);
});
test('capability collision prevents mounting calendar or preference routes',()=>{
  const m=fixture();m.router.get(cap,true,()=>null);
  assert.throws(m.mount,/collision/);assert.equal(m.router.match('GET',calendar),null);
  assert.equal(m.router.match('GET',prefs),null);assert.equal(m.router.match('POST',prefs),null);
});
test('all four routes share auth, aggregate quota and canonical owner authority',async()=>{
  const m=fixture();m.mount();
  for(const [method,path] of [['GET',calendar],['GET',cap],['GET',prefs],['POST',prefs]] as const)
    assert.equal(m.router.match(method,path)?.route.auth,true);
  assert.equal((await m.getCalendar()).status,'complete');
  const c=await m.getCap(),p=await m.getPrefs(binding(c));
  assert.deepEqual(p.value,{revision:null,enabled:false,leadDays:[]});
  assert.match(p.intent,/^[A-Za-z0-9_-]{76}$/);
  assert.ok(m.checks()>0);
  await assert.rejects(m.getCap(),{status:429}); // capability shares preference read sublimit
  assert.equal((await m.getCalendar()).status,'complete');
  await assert.rejects(m.getCalendar(),{status:429}); // aggregate cap
});
test('calendar gate and preference gate are independent and live',async()=>{
  const a=fixture();a.mount();a.disableCalendar();
  await assert.rejects(a.getCalendar(),{status:403});assert.ok((await a.getPrefs(binding(await a.getCap()))).intent);
  const b=fixture();b.mount();b.disablePrefs();
  await assert.rejects(b.getPrefs(),{status:403});await assert.rejects(b.getCap(),{status:403});
  assert.equal((await b.getCalendar()).status,'complete');
});
test('common gate denial or exception blocks all without budget consumption',async()=>{
  for(const disable of ['disableProduction','breakGate'] as const){
    const m=fixture();m.mount();m[disable]();
    await assert.rejects(m.getCalendar(),{status:403});await assert.rejects(m.getPrefs(),{status:403});
    await assert.rejects(m.getCap(),{status:403});assert.equal(m.counters.size,0);
  }
});
test('discovery and intent from the same authority permit one exact preference write',async()=>{
  const m=fixture();m.mount();
  const b=binding(await m.getCap()),p=await m.getPrefs(b);
  const saved=await m.postPrefs(b,{intent:p.intent,expectedRevision:null,enabled:true,leadDays:[30,7]});
  assert.equal(saved.status,'saved');assert.deepEqual(saved.value.leadDays,[7,30]);
  assert.equal(m.row()?.organization_id,org);
  await assert.rejects(m.postPrefs(b,{intent:p.intent,expectedRevision:null,enabled:true,leadDays:[7]}),{status:429});
});
test('canonical epoch change or owner grant revocation invalidates previous binding and intent',async()=>{
  for(const change of ['changeEpoch','revoke'] as const){
    const m=fixture();m.mount();const b=binding(await m.getCap()),p=await m.getPrefs(b);
    m[change]();await assert.rejects(m.postPrefs(b,{intent:p.intent,expectedRevision:null,enabled:true,leadDays:[7]}),{status:403});
    assert.equal(m.row(),null);
  }
});
test('missing binding denies before shared admission',async()=>{
  const m=fixture();m.mount();await assert.rejects(m.getPrefs(),{status:400});assert.equal(m.counters.size,0);
});
