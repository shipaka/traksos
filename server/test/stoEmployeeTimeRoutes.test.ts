import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db,Queryable } from '../src/db/index.ts';
import { Router,type Ctx } from '../src/http/router.ts';
import { registerStoEmployeeTimeRoutes,parseStoProposalScope,stoTimeActor } from '../src/http/stoEmployeeTimeRoutes.ts';
import { readStoTimeProposals } from '../src/services/stoEmployeeTimeProposalRead.ts';
import { sha256 } from '../src/util.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actorId=id(1), stationId=id(2);
const ctx=(query='',token='Bearer abc'):Ctx=>({
  req:{headers:{authorization:token}} as Ctx['req'],params:{},query:new URLSearchParams(query),
  body:{},rawBody:'{}',headers:{},ip:'127.0.0.1',
  user:{id:actorId,phone:'',name:null,roles:['service'],status:'active',owner_id:null},
});
test('default-off registration leaves no routes; enabled requires real dependencies',()=>{
  const r=new Router(),db={driver:'pg'} as Db;
  registerStoEmployeeTimeRoutes(r,db);
  assert.equal(r.match('GET','/api/sto-employee-time/proposals'),null);
  assert.throws(()=>registerStoEmployeeTimeRoutes(r,db,{enabled:true}),/dependencies unavailable/);
});
test('session identity comes only from authenticated bearer',()=>{
  assert.equal(stoTimeActor(ctx()).sessionId,sha256('abc'));
  const c=ctx();c.user=null;assert.throws(()=>stoTimeActor(c),/Нет доступа/);
  assert.throws(()=>stoTimeActor(ctx('token=abc','')),/Нет доступа/);
});
test('proposal scope rejects duplicate, arbitrary target and missing station',()=>{
  assert.deepEqual(parseStoProposalScope(new URLSearchParams('side=recipient')),{side:'recipient'});
  assert.deepEqual(parseStoProposalScope(new URLSearchParams('side=owner&stationId='+stationId)),{side:'owner',stationId});
  for(const s of ['side=recipient&employeeId='+id(9),'side=recipient&stationId='+stationId,
    'side=recipient&side=owner','side=owner','side=owner&stationId=bad'])
    assert.throws(()=>parseStoProposalScope(new URLSearchParams(s)),/sto_time_query/);
});
function fixture(){
  const state={live:true,owner:true,budget:true,queries:[] as {sql:string;p:unknown[]}[],budgetCalls:0};
  const q={
    async one(sql:string,p:unknown[]=[]){
      state.queries.push({sql,p});
      if(sql.includes('select true as ok')||sql.includes('select exists'))return {ok:state.live};
      if(sql.includes('select sc.id'))return state.owner?{id:stationId}:null;
      throw Error('unexpected one');
    },
    async query(sql:string,p:unknown[]=[]){
      state.queries.push({sql,p});
      return Array.from({length:101},(_,i)=>({id:id(i+100),station_id:stationId,employee_id:actorId,
        booking_id:null,state:'pending',from_ms:'100',to_ms:'200'}));
    }
  } as unknown as Queryable;
  const db={driver:'pg',one:q.one.bind(q),tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as unknown as Db;
  const r=new Router();
  registerStoEmployeeTimeRoutes(r,db,{enabled:true,target:{allowProposal:async()=>false},
    budget:{consume:async()=>{state.budgetCalls++;return state.budget;}}});
  return {state,db,r};
}
test('recipient listing is actor-scoped, bounded and excludes unrelated fields',async()=>{
  const f=fixture(),a=stoTimeActor(ctx());
  const result=await readStoTimeProposals(f.db,a,{side:'recipient'});
  assert.equal(result.items.length,100);assert.equal(result.truncated,true);
  assert.deepEqual(f.state.queries.at(-1)?.p,['recipient',actorId,null]);
  assert.deepEqual(Object.keys(result.items[0]).sort(),['bookingId','employeeId','fromMs','proposalId','state','stationId','toMs']);
});
test('owner listing requires current station ownership',async()=>{
  const f=fixture();f.state.owner=false;
  await assert.rejects(readStoTimeProposals(f.db,stoTimeActor(ctx()),{side:'owner',stationId}),/Нет доступа/);
  assert.equal(f.state.queries.length,2);
});
test('registered routes require authentication and budget before reading or writing',async()=>{
  const f=fixture();
  const match=f.r.match('GET','/api/sto-employee-time/proposals')!;
  assert.equal(match.route.auth,true);
  f.state.budget=false;
  await assert.rejects(async()=>match.route.handler(ctx('side=recipient')),/sto_time_budget/);
  assert.equal(f.state.queries.length,1);assert.equal(f.state.budgetCalls,1);
  f.state.live=false;
  await assert.rejects(async()=>match.route.handler(ctx('side=recipient')),/Нет доступа/);
  assert.equal(f.state.budgetCalls,1);
  for(const path of ['proposals/command','events/command'])
    assert.equal(f.r.match('POST','/api/sto-employee-time/'+path)?.route.auth,true);
});
