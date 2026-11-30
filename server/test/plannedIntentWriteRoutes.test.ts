import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok,type T} from './helpers.ts';
import {Router} from '../src/http/router.ts';
import {sha256} from '../src/util.ts';
import {registerPlannedIntentWriteRoutes} from '../src/http/plannedIntentWriteRoutes.ts';

let t:T,owner:{id:string;token:string},driver:typeof owner,other:typeof owner,vehicle:string,qr:string;
const code=(c:string)=>(e:any)=>e?.code===c;
const root='/api/planned-intents';
const body=(key:string)=>({vehicleId:vehicle,service:'electric',startsAt:'2026-12-03T08:00:00Z',endsAt:'2026-12-03T10:00:00Z',requestKey:key});
before(async()=>{
  t=await setup();
  owner=await t.login('+79997815001');driver=await t.login('+79997815002');other=await t.login('+79997815003');
  vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А127АА178'},owner.token)).id;
  qr=ok(await t.api('GET','/api/fleet',undefined,owner.token)).cars[0].qrCode;
  ok(await t.api('POST',`/api/qr/${qr}/join`,{},driver.token));
});
after(()=>t?.close());
const opts=()=>({db:t.db,enabled:true,sandbox:false,now:t.clock.now});
function mount(){const r=new Router();assert.equal(registerPlannedIntentWriteRoutes(r,opts()),true);return r;}
function call(r:Router,path:string,a:typeof owner,payload:unknown,token=a.token){
  const m=r.match('POST',path)!;
  return Promise.resolve().then(()=>m.route.handler({user:{id:a.id},params:m.params,req:{headers:{authorization:'Bearer '+token}},body:payload}));
}
async function effects(){
  const tables=['orders','payments','order_dispatch','performer_time_reservations','planned_order_intents','planned_order_intent_events'];
  return Promise.all(tables.map(async name=>(await t.db.one<{n:number}>('select count(*)::int as n from '+name))!.n));
}
test('registration is opt-in and excludes sandbox',()=>{
  const r=new Router();assert.equal(registerPlannedIntentWriteRoutes(r,{...opts(),enabled:false}),false);
  assert.equal(registerPlannedIntentWriteRoutes(r,{...opts(),sandbox:true}),false);
  assert.equal(r.match('POST',root),null);
  const a=mount();
  assert.deepEqual(a.match('POST',root)?.route.auth,['client','driver']);
  assert.deepEqual(a.match('POST',root+'/abc/owner-decision')?.route.auth,['client']);
});
test('strict request, duplicate submission, owner decision and safe acknowledgement',async()=>{
  const r=mount(),input=body('planned_write_0001'),before=await effects();
  await assert.rejects(call(r,root,driver,{...input,ownerId:other.id}),code('validation'));
  await assert.rejects(call(r,root,driver,input,other.token),code('forbidden'));
  await assert.rejects(call(r,root,other,input),code('forbidden'));
  const [a,b]:any[]=await Promise.all([call(r,root,driver,input),call(r,root,driver,input)]);
  assert.deepEqual(a,b);assert.equal(a.status,'awaiting_owner');
  assert.deepEqual(Object.keys(a).sort(),['bookingConfirmed','financialConsent','id','orderCreated','status','version']);
  assert.equal(a.orderCreated,false);assert.equal(a.bookingConfirmed,false);assert.equal(a.financialConsent,false);
  const decision=root+'/'+a.id+'/owner-decision';
  await assert.rejects(call(r,decision,driver,{expectedVersion:1,allow:true}),code('not_found'));
  const [x,y]:any[]=await Promise.all([call(r,decision,owner,{expectedVersion:1,allow:true}),call(r,decision,owner,{expectedVersion:1,allow:true})]);
  assert.deepEqual(x,y);assert.equal(x.status,'owner_allowed');assert.equal(x.version,2);
  await assert.rejects(call(r,decision,owner,{expectedVersion:1,allow:false}),code('planned_changed'));
  const after=await effects();assert.deepEqual(after.slice(0,4),before.slice(0,4));
  assert.equal(after[4],before[4]+1);assert.equal(after[5],before[5]+2);
});
test('owner-created intent also requires explicit decision; revoked token and revoked driver blocked',async()=>{
  const r=mount();
  const a:any=await call(r,root,owner,body('planned_write_0002'));
  assert.equal(a.status,'awaiting_owner');
  const b:any=await call(r,root,driver,body('planned_write_0003'));
  await t.db.query('delete from sessions where token_hash=$1',[sha256(driver.token)]);
  await assert.rejects(call(r,root,driver,body('planned_write_0004')),code('forbidden'));
  ok(await t.api('POST',`/api/qr/${qr}/join`,{},other.token));
  const path=root+'/'+b.id+'/owner-decision';
  await assert.rejects(call(r,path,owner,{expectedVersion:1,allow:true}),code('forbidden'));
  const closed:any=await call(r,path,owner,{expectedVersion:1,allow:false});
  assert.equal(closed.status,'rejected');
  await t.db.query('delete from sessions where token_hash=$1',[sha256(owner.token)]);
  await assert.rejects(call(r,root+'/'+a.id+'/owner-decision',owner,{expectedVersion:1,allow:true}),code('forbidden'));
});
