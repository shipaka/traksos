import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerFleetLeaseHttpModule as register,type FleetLeaseHttpOptions} from '../src/http/fleetLeaseHttpModule.ts';

const calendar='/api/fleet/lease-calendar',prefs='/api/fleet/lease-reminder-preferences';
const actorId='10000000-0000-4000-8000-000000000001';
const scope={organizationId:'org-a',authorityEpoch:'epoch-a',recipientId:actorId};
function fixture(){
  let production=true,calendarAllowed=true,preferencesAllowed=true,throwGate=false;
  const counters=new Map<string,number>();
  const one=async()=>({allowed:true,today:'2026-12-02',bucket:'29937600'});
  const db={driver:'pg',one,tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const draft=new Map(counters);
    const q={one,query:async(sql:string,p:unknown[]=[])=>{
      if(sql.includes('fleet_lease_calendar_budget')){
        const k=JSON.stringify(p.slice(0,3)),used=(draft.get(k)??0)+1;
        if(used>Number(p[3]))return [];
        draft.set(k,used);return [{used}];
      }
      if(sql.startsWith('set ')||sql.includes('fleet_lease_reminder_preferences'))return [];
      throw Error('unexpected query');
    }} as unknown as Queryable;
    const out=await fn(q);counters.clear();for(const [k,v] of draft)counters.set(k,v);
    return out;
  }} as unknown as Db;
  const router=new Router();
  const options:FleetLeaseHttpOptions={
    enabled:true,allowProduction:()=>{if(throwGate)throw Error('gate');return production;},
    calendar:{allow:()=>calendarAllowed,authority:{
      read:async()=>({scope:{organizationId:'org-a',authorityEpoch:'epoch-a',snapshotRevision:'rev-a'},coverage:'complete',revisions:[]}),
      stillCurrent:async()=>true
    }},
    preferences:{allow:()=>preferencesAllowed,authority:{lock:async()=>({...scope}),stillCurrent:async()=>true}},
    budget:{key:Buffer.alloc(32,7),perActorPerMinute:2,globalPerMinute:4,
      preferenceReadPerActorPerMinute:1,preferenceWritePerActorPerMinute:1},
    intent:{key:Buffer.alloc(32,8),deploymentId:'test',ttlMs:3000,now:()=>1_000_000}
  };
  const ctx=(query='')=>({req:{headers:{authorization:'Bearer test-bearer'}},
    user:{id:actorId,status:'active',owner_id:null,roles:['client']},
    query:new URLSearchParams(query),rawBody:'',body:{}} as unknown as Ctx);
  return {db,router,options,counters,mount:()=>register(router,db,options),
    getCalendar:()=>router.match('GET',calendar)!.route.handler(ctx('from=2026-12-02&to=2026-12-03')),
    getPrefs:()=>router.match('GET',prefs)!.route.handler(ctx()),
    disableCalendar:()=>{calendarAllowed=false;},disablePrefs:()=>{preferencesAllowed=false;},
    disableProduction:()=>{production=false;},breakGate:()=>{throwGate=true;}};
}
test('default off registers nothing without requiring dependencies',()=>{
  const m=fixture();register(m.router,m.db);
  assert.equal(m.router.match('GET',calendar),null);
  assert.equal(m.router.match('GET',prefs),null);assert.equal(m.router.match('POST',prefs),null);
});
test('all dependencies validated before either registrar mounts',()=>{
  for(const change of [
    (o:FleetLeaseHttpOptions)=>{o.preferences=undefined;},
    (o:FleetLeaseHttpOptions)=>{o.budget!.preferenceWritePerActorPerMinute=3;},
    (o:FleetLeaseHttpOptions)=>{o.intent!.key=Buffer.from(o.budget!.key);},
    (o:FleetLeaseHttpOptions)=>{o.intent!.ttlMs=0;}
  ]){
    const m=fixture();change(m.options);assert.throws(m.mount);
    assert.equal(m.router.match('GET',calendar),null);
    assert.equal(m.router.match('GET',prefs),null);assert.equal(m.router.match('POST',prefs),null);
  }
});
test('existing exact or parameter route collision prevents partial mount',()=>{
  const m=fixture();m.router.post('/api/fleet/:resource',true,()=>null);
  assert.throws(m.mount,/collision/);assert.equal(m.router.match('GET',calendar),null);
  assert.equal(m.router.match('GET',prefs),null);
  const n=fixture();n.mount();assert.throws(n.mount,/collision/);
});
test('both registrars mounted with auth and a single shared quota',async()=>{
  const m=fixture();m.mount();
  for(const [method,path] of [['GET',calendar],['GET',prefs],['POST',prefs]]){
    assert.equal(m.router.match(method!,path!)?.route.auth,true);
  }
  assert.equal((await m.getCalendar()).status,'complete');
  const p=await m.getPrefs();assert.deepEqual(p.value,{revision:null,enabled:false,leadDays:[]});
  assert.match(p.intent,/^[A-Za-z0-9_-]{76}$/);
  await assert.rejects(m.getCalendar(),{status:429});
});
test('calendar gate and preference gate are independent and live',async()=>{
  const a=fixture();a.mount();a.disableCalendar();
  await assert.rejects(a.getCalendar(),{status:403});assert.ok((await a.getPrefs()).intent);
  const b=fixture();b.mount();b.disablePrefs();
  await assert.rejects(b.getPrefs(),{status:403});assert.equal((await b.getCalendar()).status,'complete');
});
test('common gate denial or exception blocks both without budget consumption',async()=>{
  for(const disable of ['disableProduction','breakGate'] as const){
    const m=fixture();m.mount();m[disable]();
    await assert.rejects(m.getCalendar(),{status:403});await assert.rejects(m.getPrefs(),{status:403});
    assert.equal(m.counters.size,0);
  }
});
