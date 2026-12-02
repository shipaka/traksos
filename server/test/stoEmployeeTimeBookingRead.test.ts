import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db } from '../src/db/index.ts';
import type { StoTimeActor } from '../src/services/stoEmployeeWorkTimeStore.ts';
import type { StoWorkEvent } from '../src/domain/stoEmployeeWorkTime.ts';
import { projectStoBookingTime, StoEmployeeTimeBookingRead } from '../src/services/stoEmployeeTimeBookingRead.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const actor:StoTimeActor={user:{id:scope.employeeId,phone:'',name:null,status:'active',roles:[],owner_id:null},sessionId:'a'.repeat(64)};
const make=(index:number,bookingId:string,action:'start'|'pause'|'resume'|'finish',at:number)=>{
  const command={...scope,bookingId,requestId:id(100+index),expectedRevision:index,action};
  const event:StoWorkEvent={...scope,bookingId,id:command.requestId,expectedRevision:index,
    action,actorId:scope.employeeId,recordedAtMs:at};
  return {revision:index+1,request_id:command.requestId,event,command};
};
const history=[make(0,scope.bookingId,'start',100),make(1,scope.bookingId,'pause',150),
  make(2,id(4),'start',180),make(3,id(4),'finish',220),make(4,scope.bookingId,'resume',250)];
test('booking state excludes other booking, open elapsed time and employee-wide totals',()=>{
  const result=projectStoBookingTime(scope,history);
  assert.deepEqual(result,{...scope,revision:5,state:'working',recordedClosedMs:50,
    activeSinceMs:250,startedAtMs:100,finishedAtMs:null,corrections:0});
  assert.equal(JSON.stringify(result).includes(id(4)),false);
});
test('empty authorized booking is explicitly not started, with current stream revision',()=>{
  const result=projectStoBookingTime({...scope,bookingId:id(5)},history);
  assert.equal(result.state,'not_started');
  assert.equal(result.revision,5);
  assert.equal(result.activeSinceMs,null);
});
test('reject incomplete, foreign and inconsistent persisted event evidence',()=>{
  assert.throws(()=>projectStoBookingTime(scope,history.slice(1)));
  assert.throws(()=>projectStoBookingTime(scope,[{...history[0],request_id:id(999)}]));
  assert.throws(()=>projectStoBookingTime(scope,[{...history[0],event:{...history[0].event,stationId:id(6)}}]));
  assert.throws(()=>projectStoBookingTime(scope,[{...history[0],event:{...history[0].event,action:'finish'}}]));
});
function fixture(options:{allow?:boolean[];live?:boolean[];count?:string;bytes?:string;from?:number;finalOwner?:string;observed?:number}={}) {
  const calls:string[]=[];
  let authIndex=0,liveIndex=0;
  const q={
    one:async(sql:string)=>{
      if(sql.includes('service_centers')){
        calls.push('live');
        return {ok:options.live?.[liveIndex++]??true};
      }
      calls.push('stats');
      return {n:options.count??String(history.length),bytes:options.bytes??'1000'};
    },
    query:async(sql:string)=>{
      if(sql.includes('advisory')){calls.push('lock');return [];}
      calls.push('history');
      return history;
    },
  };
  const db={driver:'pg',tx:async(fn:(v:typeof q)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const service=new StoEmployeeTimeBookingRead(db,{authorize:async()=>{
    calls.push('grant');const i=authIndex++;
    if(options.allow?.[i]===false)return null;
    return {ownerId:i===1&&options.finalOwner?options.finalOwner:id(8),fromMs:options.from??0,toMs:1000,observedAtMs:options.observed??500};
  }});
  return {service,calls};
}
test('authorization precedes any history query, and is rechecked before return',async()=>{
  const f=fixture();
  const result=await f.service.read(actor,scope);
  assert.equal(result.recordedClosedMs,50);
  assert.deepEqual(f.calls,['lock','live','grant','stats','history','live','grant']);
});
test('denied grant or live scope does not probe stream',async()=>{
  const denied=fixture({allow:[false]});
  await assert.rejects(denied.service.read(actor,scope));
  assert.deepEqual(denied.calls,['lock','live','grant']);
  const foreign=fixture({live:[false]});
  await assert.rejects(foreign.service.read(actor,scope));
  assert.deepEqual(foreign.calls,['lock','live']);
});
test('revocation or expired session at final fence suppresses result',async()=>{
  const revoked=fixture({allow:[true,false]});
  await assert.rejects(revoked.service.read(actor,scope));
  const expired=fixture({live:[true,false]});
  await assert.rejects(expired.service.read(actor,scope));
});
test('reject oversized or incomplete snapshot and untrusted input before returning data',async()=>{
  const huge=fixture({bytes:'4000001'});
  await assert.rejects(huge.service.read(actor,scope));
  assert.equal(huge.calls.includes('history'),false);
  const partial=fixture({count:'6'});
  await assert.rejects(partial.service.read(actor,scope));
  const invalid=fixture();
  await assert.rejects(invalid.service.read(actor,{...scope,actorId:id(9)}));
  await assert.rejects(invalid.service.read({...actor,sessionId:'raw-token'},scope));
  assert.deepEqual(invalid.calls,[]);
});

test('historical window denies pre-grant work and future event evidence',async()=>{
  await assert.rejects(fixture({from:120}).service.read(actor,scope));
  await assert.rejects(fixture({observed:200}).service.read(actor,scope));
});
test('owner change at final grant fence suppresses booking result',async()=>{
  await assert.rejects(fixture({finalOwner:id(10)}).service.read(actor,scope));
});
