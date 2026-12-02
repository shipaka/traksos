import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db,Queryable } from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {registerStoEmployeeTimeRoutes} from '../src/http/stoEmployeeTimeRoutes.ts';
import type { StoTimeActor } from '../src/services/stoEmployeeWorkTimeStore.ts';
import { StoEmployeeTimeBookingRead } from '../src/services/stoEmployeeTimeBookingRead.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)},ownerId=id(4);
const owner={user:{id:ownerId,status:'active',roles:['service']},sessionId:'a'.repeat(64)} as StoTimeActor;
function row(index:number,bookingId:string,action:string,at:number,extra={}){
  const command={...scope,bookingId,requestId:id(100+index),expectedRevision:index,action,...extra};
  return {revision:index+1,request_id:command.requestId,command,
    event:{...scope,bookingId,id:command.requestId,expectedRevision:index,action,
      actorId:action==='correct'?ownerId:scope.employeeId,recordedAtMs:at,...extra}};
}
const finished=[row(0,scope.bookingId,'start',100),row(1,scope.bookingId,'finish',200),
  row(2,id(9),'start',220),row(3,id(9),'finish',300),
  row(4,scope.bookingId,'correct',350,{reason:'private reason',intervals:[{startMs:110,endMs:190}]})];
function fixture(options:{rows?:typeof finished;grants?:boolean[];policies?:boolean[];live?:boolean[]}={}){
  const calls:string[]=[];let g=0,p=0,l=0;
  const rows=options.rows??finished;
  const q={
    one:async(sql:string)=>{
      if(sql.includes('service_centers')){calls.push('live');return {ok:options.live?.[l++]??true};}
      calls.push('stats');return {n:String(rows.length),bytes:'1000'};
    },
    query:async(sql:string)=>{
      if(sql.includes('advisory')){calls.push('lock');return [];}
      calls.push('history');return rows;
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as unknown as Db;
  const service=new StoEmployeeTimeBookingRead(db,{authorize:async()=>{
    calls.push('grant');return options.grants?.[g++]===false?null:
      {ownerId,fromMs:50,toMs:1000,observedAtMs:500};
  }});
  const policy={allow:async()=>{calls.push('detail');return options.policies?.[p++]??true;}};
  return {service,policy,calls};
}
test('correction basis uses current corrected intervals, not original time or raw history',async()=>{
  const f=fixture(),v=await f.service.readCorrectionEvidence(owner,scope,f.policy);
  assert.deepEqual(v,{...scope,revision:5,finishedAtMs:200,recordedClosedMs:80,corrections:1,
    intervals:[{startMs:110,endMs:190}],allowedFromMs:50});
  assert.equal(JSON.stringify(v).includes('private reason'),false);
  assert.equal(JSON.stringify(v).includes(id(9)),false);
  assert.deepEqual(f.calls,['lock','live','grant','detail','grant','stats','history','live','grant','detail','grant']);
});
test('summary remains unchanged and does not expose interval detail',async()=>{
  const f=fixture(),v=await f.service.read(owner,scope);
  assert.equal(v.recordedClosedMs,80);assert.equal('intervals' in v,false);
  assert.equal(f.calls.includes('detail'),false);
});
test('employee, unrelated actor and non-service owner cannot inspect replacement basis',async()=>{
  for(const user of [{...owner.user,id:scope.employeeId},{...owner.user,id:id(8)},{...owner.user,roles:[]}]){
    const f=fixture();
    await assert.rejects(f.service.readCorrectionEvidence({...owner,user},scope,f.policy));
    assert.equal(f.calls.includes('history'),false);
  }
});
test('independent detail denial or expired grant before history fails closed',async()=>{
  for(const options of [{policies:[false]},{grants:[true,false]}]){
    const f=fixture(options);
    await assert.rejects(f.service.readCorrectionEvidence(owner,scope,f.policy));
    assert.equal(f.calls.includes('history'),false);
  }
});
test('final detail revocation, expired session or grant suppresses projected intervals',async()=>{
  for(const options of [{policies:[true,false]},{live:[true,false]},{grants:[true,true,true,false]}]){
    const f=fixture(options);
    await assert.rejects(f.service.readCorrectionEvidence(owner,scope,f.policy));
    assert.equal(f.calls.includes('history'),true);
  }
});
test('unfinished and unstarted bookings cannot supply correction basis',async()=>{
  for(const rows of [finished.slice(0,1),[]]){
    const f=fixture({rows});
    await assert.rejects(f.service.readCorrectionEvidence(owner,scope,f.policy),/sto_time_correction_not_finished/);
  }
});
test('correction endpoint separately default-off and dependencies checked before registration',()=>{
  const db={driver:'pg'} as Db,r=new Router(),target={allowProposal:async()=>false},budget={consume:async()=>true};
  registerStoEmployeeTimeRoutes(r,db,{enabled:true,target,budget,
    bookingRead:{enabled:true,policy:{allow:async()=>false}}});
  assert.equal(r.match('GET','/api/sto-employee-time/correction-evidence'),null);
  const missing=new Router();
  assert.throws(()=>registerStoEmployeeTimeRoutes(missing,db,{enabled:true,target,budget,
    correctionEvidence:{enabled:true,policy:{allow:async()=>false}}}),/dependencies unavailable/);
  assert.equal(missing.match('GET','/api/sto-employee-time/proposals'),null);
  const on=new Router();
  registerStoEmployeeTimeRoutes(on,db,{enabled:true,target,budget,bookingRead:{enabled:true,policy:{allow:async()=>false}},
    correctionEvidence:{enabled:true,policy:{allow:async()=>false}}});
  assert.equal(on.match('GET','/api/sto-employee-time/correction-evidence')?.route.auth,true);
  assert.equal(on.match('POST','/api/sto-employee-time/correction-evidence'),null);
});
