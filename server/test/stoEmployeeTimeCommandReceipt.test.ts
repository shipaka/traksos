import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {sha256} from '../src/util.ts';
import {Router} from '../src/http/router.ts';
import {registerStoEmployeeTimeRoutes} from '../src/http/stoEmployeeTimeRoutes.ts';
import {StoEmployeeTimeCommandReceipt,parseStoTimeReceiptLookup} from '../src/services/stoEmployeeTimeCommandReceipt.ts';
import {stoTimeCommandKey,type StoTimeActor,type StoTimeCommand} from '../src/services/stoEmployeeWorkTimeStore.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const actor:StoTimeActor={user:{id:scope.employeeId,phone:'',name:null,status:'active',roles:[],owner_id:null},sessionId:'a'.repeat(64)};
const command:StoTimeCommand={...scope,action:'start',requestId:id(4),expectedRevision:0};
const lookup={...scope,requestId:command.requestId,fingerprint:sha256(stoTimeCommandKey(command))};
const row={revision:1,command,event:{...scope,id:command.requestId,action:'start',actorId:actor.user.id,
  recordedAtMs:100,expectedRevision:0}};
function fixture(o:{row?:typeof row|null;policy?:boolean[];grant?:boolean[];live?:boolean[];clock?:string}={}){
  const calls:string[]=[];let p=0,g=0,l=0;
  const q={
    one:async(sql:string)=>{
      if(sql.includes('service_centers')){calls.push('live');return o.live?.[l++]===false?null:{status:'in_work'};}
      if(sql.includes('sto_employee_work_time_events')){calls.push('receipt');return o.row===undefined?row:o.row;}
      if(sql.includes('clock_timestamp')){calls.push('clock');return {ms:o.clock??'500'};}
      throw Error('unexpected query');
    },
    query:async(sql:string)=>{if(!sql.includes('pg_advisory_xact_lock'))throw Error('unexpected write');calls.push('lock');return [];}
  } as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as unknown as Db;
  const service=new StoEmployeeTimeCommandReceipt(db,{authorize:async(_q,i)=>{
    calls.push('grant');assert.equal(i.mode,'replay');return o.grant?.[g++]??true;
  }},{allowReceipt:async()=>{calls.push('policy');return o.policy?.[p++]??true;}});
  return {service,calls};
}
test('exact canonical receipt uses original revision and timestamp without writing',async()=>{
  const f=fixture();
  assert.deepEqual(await f.service.lookup(actor,lookup),{requestId:id(4),state:'confirmed',revision:1,recordedAtMs:100});
  assert.deepEqual(f.calls,['lock','live','policy','receipt','clock','grant','live','policy','clock','grant']);
});
test('absent receipt is unconfirmed, never safe to resend or cancelled',async()=>{
  const f=fixture({row:null});
  assert.deepEqual(await f.service.lookup(actor,lookup),{requestId:id(4),state:'unconfirmed'});
  assert.equal(f.calls.includes('grant'),false);
});
test('foreign actor, different booking, changed fingerprint and mismatched row are indistinguishable from absent',async()=>{
  const cases=[
    {f:fixture({row:{...row,event:{...row.event,actorId:id(9)}}}),l:lookup},
    {f:fixture(),l:{...lookup,bookingId:id(9)}},
    {f:fixture(),l:{...lookup,fingerprint:'b'.repeat(64)}},
    {f:fixture({row:{...row,revision:2}}),l:lookup}
  ];
  for(const c of cases)assert.deepEqual(await c.f.service.lookup(actor,c.l),{requestId:id(4),state:'unconfirmed'});
});
test('policy denial and inactive session block probing the receipt',async()=>{
  for(const o of [{policy:[false]},{live:[false]}]){
    const f=fixture(o);await assert.rejects(f.service.lookup(actor,lookup));
    assert.equal(f.calls.includes('receipt'),false);
  }
});
test('revocation of current policy, grant or live scope suppresses confirmed receipt',async()=>{
  for(const o of [{policy:[true,false]},{grant:[false]},{grant:[true,false]},{live:[true,false]}])
    await assert.rejects(fixture(o).service.lookup(actor,lookup));
});
test('strict lookup, invalid clock and absent policy fail closed',async()=>{
  for(const x of [{...lookup,action:'start'},{...lookup,fingerprint:'bad'},{...lookup,requestId:'bad'}])
    assert.throws(()=>parseStoTimeReceiptLookup(x));
  for(const clock of ['invalid','99',''])await assert.rejects(fixture({clock}).service.lookup(actor,lookup));
  await assert.rejects(fixture().service.lookup({...actor,sessionId:'raw-token'},lookup));
});
test('receipt route independently default-off and no missing policy fallback',()=>{
  const db={driver:'pg'} as Db,r=new Router(),target={allowProposal:async()=>false},budget={consume:async()=>true};
  const common={enabled:true,target,budget};
  registerStoEmployeeTimeRoutes(r,db,common);
  assert.equal(r.match('POST','/api/sto-employee-time/events/receipt'),null);
  const invalid=new Router();
  assert.throws(()=>registerStoEmployeeTimeRoutes(invalid,db,{...common,commandReceipt:{enabled:true}}),/dependencies unavailable/);
  const on=new Router();
  registerStoEmployeeTimeRoutes(on,db,{...common,commandReceipt:{enabled:true,policy:{allowReceipt:async()=>false}}});
  assert.equal(on.match('POST','/api/sto-employee-time/events/receipt')?.route.auth,true);
  assert.equal(on.match('GET','/api/sto-employee-time/events/receipt'),null);
});
