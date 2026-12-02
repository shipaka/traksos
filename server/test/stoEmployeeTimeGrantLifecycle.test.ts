import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db,Queryable } from '../src/db/index.ts';
import { StoEmployeeTimeGrantLifecycle,parseGrantCommand } from '../src/services/stoEmployeeTimeGrantLifecycle.ts';
import type { StoTimeActor } from '../src/services/stoEmployeeWorkTimeStore.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1), employee=id(2), station=id(3), booking=id(4), proposal=id(5);
const actor=(who:string):StoTimeActor=>({sessionId:'a'.repeat(64),user:{id:who,phone:'',name:null,roles:who===owner?['service']:['client'],status:'active',owner_id:null}});
const scope={stationId:station,employeeId:employee,proposalId:proposal,bookingId:null};
const invite={...scope,action:'propose',fromMs:100,toMs:1000};
type Proposal={id:string;station_id:string;employee_id:string;booking_id:string|null;owner_id:string;from_ms:string;to_ms:string;state:string;accepted_at_ms:string|null};
function fixture(){
  const state={now:200,live:true,session:true,target:true,owner,booking:true,p:null as Proposal|null,grants:0,revocations:0,
    membership:null as null|{owner_id:string;from_ms:string;to_ms:string;accepted_at_ms:string;revoked_at_ms:null}};
  const q={
    async query(sql:string){if(sql.includes('pg_advisory'))return [];
      if(sql.includes('update sto_employee')){state.revocations++;return [];}throw Error('unexpected query');},
    async one(sql:string,p:unknown[]=[]){
      if(sql.includes('from service_centers'))return state.live?{owner_id:state.owner,owner_roles:['service'],actor_roles:p[1]===owner?['service']:['client']}:null;
      if(sql.includes('from service_bookings'))return state.booking?{id:booking}:null;
      if(sql.includes('from sto_employee_time_grant_proposals'))return state.p;
      if(sql.includes('as ms'))return {ms:String(state.now)};
      if(sql.includes('as ok'))return {ok:state.session};
      if(sql.includes('from sto_employee_time_membership_grants'))return state.membership;
      if(sql.includes('insert into sto_employee_time_grant_proposals')){
        state.p={id:String(p[0]),station_id:String(p[1]),employee_id:String(p[2]),booking_id:p[3] as string|null,owner_id:String(p[4]),from_ms:String(p[5]),to_ms:String(p[6]),state:'pending',accepted_at_ms:null};return state.p;
      }
      if(sql.includes('insert into sto_employee_time_')&&sql.includes('_grants')){state.grants++;return {station_id:station};}
      if(sql.includes("set state='accepted'")){state.p!.state='accepted';state.p!.accepted_at_ms=String(p[1]);return state.p;}
      if(sql.includes("set state='revoked'")){state.p!.state='revoked';return state.p;}
      throw Error('unexpected one '+sql);
    },
  } as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(f:(q:Queryable)=>Promise<T>)=>f(q)} as unknown as Db;
  const service=new StoEmployeeTimeGrantLifecycle(db,{allowProposal:async()=>state.target});
  return {state,run:(who:string,c:unknown)=>service.execute(actor(who),c)};
}
test('only strict proposal commands, no injected owner or session',()=>{
  assert.throws(()=>parseGrantCommand({...invite,ownerId:owner}),/sto_grant_invalid/);
  assert.throws(()=>parseGrantCommand({...invite,toMs:10}),/sto_grant_window/);
});
test('owner proposal alone grants nothing; exact employee accepts once',async()=>{
  const f=fixture();
  assert.equal((await f.run(owner,invite)).state,'pending');
  assert.equal(f.state.grants,0);
  assert.equal((await f.run(owner,invite)).state,'pending');
  const accept={...scope,action:'accept'};
  await assert.rejects(f.run(owner,accept),/Нет доступа/);
  assert.equal((await f.run(employee,accept)).state,'accepted');
  assert.equal((await f.run(employee,accept)).state,'accepted');
  assert.equal(f.state.grants,1);
});
test('foreign account cannot propose, accept, revoke or impersonate employee',async()=>{
  const f=fixture();await assert.rejects(f.run(employee,invite),/Нет доступа/);
  await f.run(owner,invite);
  for(const action of ['accept','revoke'])await assert.rejects(f.run(id(9),{...scope,action}),/Нет доступа/);
  assert.equal(f.state.grants,0);
});
test('same key changed window or scope denied, expiry or revoked session deny',async()=>{
  const f=fixture();await f.run(owner,invite);
  await assert.rejects(f.run(owner,{...invite,toMs:900}),/sto_grant_retry_mismatch/);
  await assert.rejects(f.run(owner,{...invite,employeeId:id(9)}),/Нет доступа/);
  f.state.now=1000;
  await assert.rejects(f.run(employee,{...scope,action:'accept'}),/sto_grant_expired/);
  f.state.session=false;
  await assert.rejects(f.run(employee,{...scope,action:'accept'}),/Нет доступа/);
});
test('employee revocation terminal; membership revokes child assignments',async()=>{
  const f=fixture();await f.run(owner,invite);
  await f.run(employee,{...scope,action:'accept'});
  assert.equal((await f.run(employee,{...scope,action:'revoke'})).state,'revoked');
  assert.equal(f.state.revocations,3);
  assert.equal((await f.run(employee,{...scope,action:'revoke'})).state,'revoked');
  await assert.rejects(f.run(employee,{...scope,action:'accept'}),/sto_grant_terminal/);
});
test('booking assignment requires current accepted membership and exact booking',async()=>{
  const f=fixture(), c={...invite,bookingId:booking,fromMs:200,toMs:800};
  await assert.rejects(f.run(owner,c),/Нет доступа/);
  f.state.membership={owner_id:owner,from_ms:'100',accepted_at_ms:'200',to_ms:'1000',revoked_at_ms:null};
  f.state.booking=false;await assert.rejects(f.run(owner,c),/Нет доступа/);
  f.state.booking=true;assert.equal((await f.run(owner,c)).state,'pending');
  f.state.membership=null;
  await assert.rejects(f.run(employee,{...scope,bookingId:booking,action:'accept'}),/Нет доступа/);
  assert.equal(f.state.grants,0);
});
test('owner change prevents previous invitation acceptance',async()=>{
  const f=fixture();await f.run(owner,invite);f.state.owner=id(9);
  await assert.rejects(f.run(employee,{...scope,action:'accept'}),/Нет доступа/);
});

test('unverified or withdrawn target authority denies new proposals and exact replay',async()=>{
  const f=fixture();f.state.target=false;
  await assert.rejects(f.run(owner,invite),/Нет доступа/);
  assert.equal(f.state.p,null);
  f.state.target=true;await f.run(owner,invite);
  f.state.target=false;await assert.rejects(f.run(owner,invite),/Нет доступа/);
  assert.equal(f.state.grants,0);
});
