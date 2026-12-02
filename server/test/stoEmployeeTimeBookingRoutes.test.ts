import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db,Queryable } from '../src/db/index.ts';
import { Router,type Ctx } from '../src/http/router.ts';
import { registerStoEmployeeTimeRoutes,parseStoBookingTimeQuery } from '../src/http/stoEmployeeTimeRoutes.ts';
import { sha256 } from '../src/util.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)},owner=id(4);
const query=new URLSearchParams(scope).toString();
const endpoint='/api/sto-employee-time/booking-state';
const ctx=(raw=query):Ctx=>({
  req:{headers:{authorization:'Bearer abc'}} as Ctx['req'],params:{},query:new URLSearchParams(raw),
  body:{},rawBody:'',headers:{},ip:'127.0.0.1',
  user:{id:scope.employeeId,phone:'',name:null,roles:[],status:'active',owner_id:null},
});
const target={allowProposal:async()=>false};
test('booking route has independent off switch and requires policy before registration',()=>{
  const db={driver:'pg'} as Db,r=new Router(),budget={consume:async()=>true};
  registerStoEmployeeTimeRoutes(r,db,{enabled:true,target,budget});
  assert.equal(r.match('GET',endpoint),null);
  const invalid=new Router();
  assert.throws(()=>registerStoEmployeeTimeRoutes(invalid,db,{enabled:true,target,budget,
    bookingRead:{enabled:true}}),/disclosure policy unavailable/);
  assert.equal(invalid.match('GET','/api/sto-employee-time/proposals'),null);
});
test('booking query accepts exactly three canonical IDs without arbitrary selectors',()=>{
  assert.deepEqual(parseStoBookingTimeQuery(new URLSearchParams(query)),scope);
  for(const raw of [query+'&stationId='+id(9),query+'&token=abc',query+'&revision=0',
    'stationId='+id(1),'stationId=bad&employeeId='+id(2)+'&bookingId='+id(3)])
    assert.throws(()=>parseStoBookingTimeQuery(new URLSearchParams(raw)));
});
function fixture(){
  const state={budget:true,live:true,finalLive:true,policy:true,grant:true,historyReads:0,
    locks:0,policyCalls:0,sessionCalls:0,ops:[] as string[]};
  const membership={owner_id:owner,accepted_at_ms:'100',from_ms:'90',to_ms:'1000',revoked_at_ms:null};
  const q={
    async one(sql:string,p:unknown[]=[]){
      if(sql.includes('select true as ok'))return {ok:true};
      if(sql.includes('select sc.owner_id'))return {owner_id:owner,owner_roles:['service'],actor_roles:[]};
      if(sql.includes('membership_grants'))return membership;
      if(sql.includes('booking_grants'))return state.grant?{...membership,accepted_at_ms:'120'}:null;
      if(sql.includes('as session_ok'))return {at_ms:'500',session_ok:true};
      if(sql.includes('count(*)'))return {n:'0',bytes:'0'};
      throw Error('unexpected tx query: '+sql);
    },
    async query(sql:string,p:unknown[]=[]){
      if(sql.includes('advisory')){state.locks++;return [];}
      state.historyReads++;return [];
    }
  } as unknown as Queryable;
  const db={driver:'pg',one:async(_sql:string,p:unknown[])=>{
    assert.deepEqual(p,[sha256('abc'),scope.employeeId]);
    return {ok:state.sessionCalls++===0?state.live:state.finalLive};
  },tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as unknown as Db;
  const r=new Router();
  registerStoEmployeeTimeRoutes(r,db,{enabled:true,target,
    budget:{consume:async(actorId,op)=>{assert.equal(actorId,scope.employeeId);state.ops.push(op);return state.budget;}},
    bookingRead:{enabled:true,policy:{allow:async(_q,input)=>{
      state.policyCalls++;assert.deepEqual(input.scope,scope);
      return state.policy;
    }}}});
  return {r,state,handler:async(c:Ctx)=>r.match('GET',endpoint)!.route.handler(c)};
}
test('authenticated GET returns exact minimal booking projection through real reader',async()=>{
  const f=fixture();
  assert.equal(f.r.match('GET',endpoint)!.route.auth,true);
  assert.equal(f.r.match('POST',endpoint),null);
  assert.deepEqual(await f.handler(ctx()),{...scope,revision:0,state:'not_started',
    recordedClosedMs:0,activeSinceMs:null,startedAtMs:null,finishedAtMs:null,corrections:0});
  assert.deepEqual(f.state.ops,['time-read']);
  assert.equal(f.state.historyReads,1);assert.equal(f.state.policyCalls,2);
  assert.equal(f.state.sessionCalls,2);
});
test('missing bearer and expired session never consume budget or query work history',async()=>{
  const f=fixture(),c=ctx();c.req.headers.authorization=undefined;
  await assert.rejects(f.handler(c));assert.deepEqual(f.state.ops,[]);
  f.state.live=false;await assert.rejects(f.handler(ctx()));
  assert.deepEqual(f.state.ops,[]);assert.equal(f.state.locks,0);
});
test('budget and malformed scope stop before acquiring employee lock',async()=>{
  const f=fixture();f.state.budget=false;
  await assert.rejects(f.handler(ctx()),/sto_time_budget/);
  assert.equal(f.state.locks,0);
  const g=fixture();await assert.rejects(g.handler(ctx(query+'&employeeId='+id(9))));
  assert.equal(g.state.locks,0);
});
test('missing current assignment or denied independent disclosure never reads history',async()=>{
  const f=fixture();f.state.grant=false;await assert.rejects(f.handler(ctx()));
  assert.equal(f.state.historyReads,0);assert.equal(f.state.policyCalls,0);
  const g=fixture();g.state.policy=false;await assert.rejects(g.handler(ctx()));
  assert.equal(g.state.historyReads,0);assert.equal(g.state.policyCalls,1);
});
test('session invalidation after projection suppresses response',async()=>{
  const f=fixture();f.state.finalLive=false;await assert.rejects(f.handler(ctx()));
  assert.equal(f.state.historyReads,1);assert.equal(f.state.sessionCalls,2);
});
