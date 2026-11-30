import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setup, ok, type T } from './helpers.ts';
import { Router } from '../src/http/router.ts';
import { PlannedOrderIntentService } from '../src/services/plannedOrderIntent.ts';
import { registerPlannedContactPreferenceRoutes } from '../src/http/plannedContactPreferenceRoutes.ts';
import { sha256 } from '../src/util.ts';

let t:T, actor:{id:string;token:string}, other:typeof actor, intentId:string;
const path=()=>'/api/planned-intents/'+intentId+'/contact-preference';
const code=(c:string)=>(e:any)=>e?.code===c;
before(async()=>{
  t=await setup();
  await t.db.exec(await readFile(new URL('../../docs/sql/planned_contact_preference_candidate.sql',import.meta.url),'utf8'));
  actor=await t.login('+79997813001');other=await t.login('+79997813002');
  const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А125АА178'},actor.token));
  const service=new PlannedOrderIntentService(t.db,t.clock.now);
  intentId=(await service.request(actor,{vehicleId:car.id,service:'diag',startsAt:'2026-12-03T08:00:00Z',endsAt:'2026-12-03T10:00:00Z',requestKey:'contact_route_001'})).id;
});
after(()=>t?.close());
const opts=()=>({db:t.db,enabled:true,schemaReady:true,sandbox:false,now:t.clock.now});
// Registrar tests exercise matched handlers, not the complete HTTP middleware.
function mounted(){
  const r=new Router();
  assert.equal(registerPlannedContactPreferenceRoutes(r,opts()),true);
  return r;
}
function invoke(r:Router,method:string,who:{id:string;token:string},body?:unknown,token=who.token){
  const m=r.match(method,path())!;
  assert.deepEqual(m.route.auth,['client','driver']);
  return Promise.resolve().then(()=>m.route.handler({user:{id:who.id},req:{headers:{authorization:'Bearer '+token}},params:m.params,body}));
}
test('not registered without explicit enablement, schema attestation and sandbox exclusion',()=>{
  for(const flags of [{enabled:false},{schemaReady:false},{sandbox:true}]){
    const r=new Router();
    assert.equal(registerPlannedContactPreferenceRoutes(r,{...opts(),...flags}),false);
    assert.equal(r.match('GET',path()),null);
    assert.equal(r.match('PUT',path()),null);
  }
});
test('strict request, own session, exact ACK and no foreign disclosure',async()=>{
  const r=mounted();
  const input={expectedRevision:0,requestId:'route-contact-001',window:{start:'2026-12-02T10:00+03:00',end:'2026-12-02T12:00+03:00',timeZone:'Europe/Moscow'}};
  await assert.rejects(invoke(r,'PUT',actor,{...input,actorId:other.id}),code('validation'));
  await assert.rejects(invoke(r,'GET',other),code('not_found'));
  await assert.rejects(invoke(r,'GET',actor,undefined,other.token),code('forbidden'));
  const ack:any=await invoke(r,'PUT',actor,input);
  assert.equal(ack.appliedRevision,1);assert.equal(ack.revision,1);assert.equal(ack.replay,false);
  const state:any=await invoke(r,'GET',actor);
  assert.equal(state.advice.kind,'upcoming');assert.equal(state.revision,1);assert.equal(state.editable,true);
  await t.db.query('delete from sessions where token_hash=$1',[sha256(actor.token)]);
  await assert.rejects(invoke(r,'GET',actor),code('forbidden'));
  await assert.rejects(invoke(r,'PUT',actor,input),code('forbidden'));
});
