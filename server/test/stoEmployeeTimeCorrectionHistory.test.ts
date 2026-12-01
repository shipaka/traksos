import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {registerStoEmployeeTimeRoutes} from '../src/http/stoEmployeeTimeRoutes.ts';
import {projectStoCorrectionHistory} from '../src/domain/stoEmployeeTimeCorrectionHistory.ts';
import type {StoWorkEvent} from '../src/domain/stoEmployeeWorkTime.ts';
import type {StoTimeActor} from '../src/services/stoEmployeeWorkTimeStore.ts';
import {StoEmployeeTimeBookingRead} from '../src/services/stoEmployeeTimeBookingRead.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)},ownerId=id(4),other=id(5);
const owner={user:{id:ownerId,status:'active',roles:['service']},sessionId:'a'.repeat(64)} as StoTimeActor;
function base(n:number,b:string,at:number){
  return {...scope,bookingId:b,id:id(n+100),actorId:scope.employeeId,recordedAtMs:at,expectedRevision:n};
}
const events:StoWorkEvent[]=[
  {...base(0,scope.bookingId,100),action:'start'},
  {...base(1,scope.bookingId,150),action:'pause'},
  {...base(2,other,160),action:'start'},
  {...base(3,other,180),action:'finish'},
  {...base(4,scope.bookingId,200),action:'resume'},
  {...base(5,scope.bookingId,250),action:'finish'},
  {...base(6,scope.bookingId,300),action:'correct',actorId:ownerId,reason:'First correction',intervals:[{startMs:110,endMs:150},{startMs:200,endMs:240}]},
  {...base(7,other,310),action:'correct',actorId:ownerId,reason:'Other booking secret',intervals:[]},
  {...base(8,scope.bookingId,320),action:'correct',actorId:ownerId,reason:'Second correction',intervals:[]}
];
function stored(e:StoWorkEvent){
  const cmd={stationId:e.stationId,employeeId:e.employeeId,bookingId:e.bookingId,expectedRevision:e.expectedRevision,
    requestId:e.id,action:e.action,...(e.action==='correct'?{reason:e.reason,intervals:e.intervals}:{})};
  return {revision:e.expectedRevision+1,request_id:e.id,event:e,command:cmd};
}
test('exact chronological audit shows original and successive replacement intervals',()=>{
  const result=projectStoCorrectionHistory(scope,events);
  assert.deepEqual(result,{...scope,revision:9,corrections:2,entries:[
    {revision:7,actorId:ownerId,recordedAtMs:300,reason:'First correction',
      before:[{startMs:100,endMs:150},{startMs:200,endMs:250}],
      after:[{startMs:110,endMs:150},{startMs:200,endMs:240}],beforeMs:100,afterMs:80},
    {revision:9,actorId:ownerId,recordedAtMs:320,reason:'Second correction',
      before:[{startMs:110,endMs:150},{startMs:200,endMs:240}],after:[],beforeMs:80,afterMs:0}
  ]});
  assert.equal(JSON.stringify(result).includes('Other booking secret'),false);
  assert.equal(JSON.stringify(result).includes(other),false);
});
test('no corrections is an explicit complete empty history, including active or absent booking',()=>{
  assert.equal(projectStoCorrectionHistory(scope,events.slice(0,1)).corrections,0);
  assert.deepEqual(projectStoCorrectionHistory({...scope,bookingId:id(9)},events).entries,[]);
});
test('reject incomplete stream and overlapping corrected intervals',()=>{
  assert.throws(()=>projectStoCorrectionHistory(scope,events.slice(1)));
  const bad=[...events.slice(0,6),{...events[6],intervals:[{startMs:140,endMs:170}]}] as StoWorkEvent[];
  assert.throws(()=>projectStoCorrectionHistory(scope,bad));
});
test('bounded history fails closed instead of returning partial audit',()=>{
  const history=events.slice(0,6);
  for(let n=6;n<107;n++)history.push({...base(n,scope.bookingId,300+n),action:'correct',
    actorId:ownerId,reason:'correction',intervals:[]});
  assert.throws(()=>projectStoCorrectionHistory(scope,history),/sto_time_correction_history_limit/);
});
function fixture(options:{policy?:boolean[];grant?:boolean[];live?:boolean[]}={}){
  const calls:string[]=[];let p=0,g=0,l=0;
  const q={
    one:async(sql:string)=>{if(sql.includes('service_centers')){
      calls.push('live');return {ok:options.live?.[l++]??true};}
      calls.push('stats');return {n:String(events.length),bytes:'1000'};},
    query:async(sql:string)=>{if(sql.includes('advisory')){calls.push('lock');return [];}
      calls.push('history');return events.map(stored);}
  } as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as unknown as Db;
  const service=new StoEmployeeTimeBookingRead(db,{authorize:async()=>{
    calls.push('grant');return options.grant?.[g++]===false?null:{ownerId,fromMs:50,toMs:1000,observedAtMs:500};
  }});
  const policy={allowHistory:async()=>{calls.push('audit');return options.policy?.[p++]??true;}};
  return {service,policy,calls};
}
test('separate audit permission before and after history; summary never exposes reason or actor',async()=>{
  const f=fixture(),v=await f.service.readCorrectionHistory(owner,scope,f.policy);
  assert.equal(v.corrections,2);
  assert.deepEqual(f.calls,['lock','live','grant','audit','grant','stats','history','live','grant','audit','grant']);
  const summary=await fixture().service.read(owner,scope);
  assert.equal('entries' in summary,false);assert.equal(JSON.stringify(summary).includes('First correction'),false);
});
test('employee/foreign owner, denied audit or final revocation fail closed',async()=>{
  for(const user of [{...owner.user,id:scope.employeeId},{...owner.user,id:id(8)}]){
    const f=fixture();await assert.rejects(f.service.readCorrectionHistory({...owner,user},scope,f.policy));
    assert.equal(f.calls.includes('history'),false);
  }
  for(const options of [{policy:[false]},{policy:[true,false]},{grant:[true,true,true,false]},{live:[true,false]}]){
    const f=fixture(options);await assert.rejects(f.service.readCorrectionHistory(owner,scope,f.policy));
  }
});
test('history route independent default-off and no interval-only policy fallback',()=>{
  const db={driver:'pg'} as Db,r=new Router(),target={allowProposal:async()=>false},budget={consume:async()=>true};
  const common={enabled:true,target,budget,bookingRead:{enabled:true,policy:{allow:async()=>false}},
    correctionEvidence:{enabled:true,policy:{allow:async()=>false}}};
  registerStoEmployeeTimeRoutes(r,db,common);
  assert.equal(r.match('GET','/api/sto-employee-time/correction-history'),null);
  const invalid=new Router();
  assert.throws(()=>registerStoEmployeeTimeRoutes(invalid,db,{...common,correctionHistory:{enabled:true}}),/dependencies unavailable/);
  assert.equal(invalid.match('GET','/api/sto-employee-time/proposals'),null);
  const on=new Router();
  registerStoEmployeeTimeRoutes(on,db,{...common,correctionHistory:{enabled:true,policy:{allowHistory:async()=>false}}});
  assert.equal(on.match('GET','/api/sto-employee-time/correction-history')?.route.auth,true);
  assert.equal(on.match('POST','/api/sto-employee-time/correction-history'),null);
});
