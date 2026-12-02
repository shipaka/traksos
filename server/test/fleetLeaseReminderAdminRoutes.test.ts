import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerFleetLeaseReminderAdminRoutes} from '../src/http/fleetLeaseReminderAdminRoutes.ts';
import {createFleetLeaseReminderMonitorBudget} from '../src/services/fleetLeaseReminderMonitorBudget.ts';

const actor='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const path='/api/admin/fleet/lease-reminder-health',token='test-token';
const row={business_day:'2026-12-02',total:'6',pending:'2',running:'1',done:'2',exhausted:'1',ready:'1',expired:'1'};
function fixture(){
  let production=true,live=true,policy=true,budget=true,failRead=false,revokeOnRead=false;
  let reads=0,admissions=0,checks=0;
  const db={driver:'pg',one:async(sql:string,p:unknown[])=>{
    assert.match(sql,/admin_preview_until is null/);assert.match(sql,/delete_requested_at is null/);
    assert.deepEqual(p,[createHash('sha256').update(token).digest('hex'),actor]);return {allowed:live};
  },tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn({query:async(sql:string)=>{
    if(sql.startsWith('set '))return [];
    ++reads;if(revokeOnRead)policy=false;if(failRead)throw Error('private db error');
    return [row];
  }} as unknown as Queryable)} as unknown as Db;
  const r=new Router();
  const options={enabled:true,allowProduction:()=>production,authority:{stillAllowed:async(i:{actorId:string;sessionHash:string})=>{
    ++checks;assert.equal(i.actorId,actor);assert.equal(i.sessionHash,createHash('sha256').update(token).digest('hex'));return policy;
  }},budget:{consume:async(id:string)=>{++admissions;assert.equal(id,actor);return budget;}}};
  const ctx=()=>({user:{id:actor,roles:['admin'],status:'active',owner_id:null},
    req:{headers:{authorization:'Bearer '+token}},query:new URLSearchParams(),rawBody:'',body:null});
  const call=(c=ctx())=>Promise.resolve().then(()=>r.match('GET',path)!.route.handler(c as unknown as Ctx));
  return {r,db,options,ctx,call,register:()=>registerFleetLeaseReminderAdminRoutes(r,db,options),
    counts:()=>({reads,admissions,checks}),denyProduction:()=>{production=false;},denyLive:()=>{live=false;},
    denyPolicy:()=>{policy=false;},denyBudget:()=>{budget=false;},failRead:()=>{failRead=true;},revokeOnRead:()=>{revokeOnRead=true;}};
}
test('default off, missing dependencies and route collisions do not mount a route',()=>{
  const m=fixture();registerFleetLeaseReminderAdminRoutes(m.r,m.db);assert.equal(m.r.match('GET',path),null);
  assert.throws(()=>registerFleetLeaseReminderAdminRoutes(m.r,m.db,{enabled:true}));
  m.register();assert.deepEqual(m.r.match('GET',path)?.route.auth,['admin']);
  assert.throws(m.register);assert.equal(m.r.match('POST',path),null);
});
test('only exact active administrator identity and empty input accepted',async()=>{
  for(const roles of [['moderator'],['admin','client'],['client'],[]]){
    const m=fixture();m.register();const c=m.ctx();c.user.roles=roles;
    await assert.rejects(m.call(c),{status:403});assert.equal(m.counts().admissions,0);
  }
  const m=fixture();m.register();
  const c=m.ctx();c.query.set('recipient_id',other);
  await assert.rejects(m.call(c),{status:400});assert.equal(m.counts().reads,0);
  const h=m.ctx();h.req.headers.authorization='Bearer ';await assert.rejects(m.call(h),{status:403});
});
test('production gate, current session or independent staff authority denial blocks admission',async()=>{
  for(const action of ['denyProduction','denyLive','denyPolicy'] as const){
    const m=fixture();m.register();m[action]();await assert.rejects(m.call(),{status:403});
    assert.equal(m.counts().admissions,0);assert.equal(m.counts().reads,0);
  }
});
test('budget denial blocks read; successful response is aggregate and reauthorized',async()=>{
  const a=fixture();a.register();a.denyBudget();await assert.rejects(a.call(),{status:429});assert.equal(a.counts().reads,0);
  const b=fixture();b.register();assert.deepEqual(await b.call(),{businessDay:'2026-12-02',total:6,pending:2,
    running:1,done:2,exhausted:1,ready:1,expired:1});
  assert.deepEqual(b.counts(),{reads:1,admissions:1,checks:3});
});
test('late authority revocation denies disclosure; failed health read stays unavailable',async()=>{
  const a=fixture();a.register();a.revokeOnRead();await assert.rejects(a.call(),{status:403});
  const b=fixture();b.register();b.failRead();await assert.rejects(b.call(),{status:503,code:'lease_reminder_monitor_unavailable'});
});
test('durable budget shares a global limit, rolls back actor denial and stores only pseudonyms',async()=>{
  let store=new Map<string,number>(),bucket='29937600';
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const draft=new Map(store);
    const q={one:async()=>({bucket}),query:async(sql:string,p:unknown[]=[])=>{
      if(sql.startsWith('set '))return [];
      assert.match(String(p[0]),/^[0-9a-f]{64}$/);assert.notEqual(p[0],actor);assert.notEqual(p[0],other);
      const k=p[0]+':'+p[1],n=(draft.get(k)??0)+1;
      if(n>Number(p[2]))return [];draft.set(k,n);return [{used:n}];
    }} as unknown as Queryable;
    const value=await fn(q);store=draft;return value;
  }} as unknown as Db;
  const opts={key:Buffer.alloc(32,7),perActorPerMinute:1,globalPerMinute:2};
  const a=createFleetLeaseReminderMonitorBudget(db,opts),b=createFleetLeaseReminderMonitorBudget(db,opts);
  assert.equal(await a.consume(actor),true);assert.equal(await b.consume(actor),false);
  assert.equal(await b.consume(other),true);assert.equal(await a.consume(other),false);
  assert.deepEqual([...store.values()].sort(),[1,1,2]);
  bucket='29937601';assert.equal(await a.consume(actor),true);
  assert.equal(await a.consume('invalid'),false);
});
