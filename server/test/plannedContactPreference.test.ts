import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setup, ok, type T } from './helpers.ts';
import { PlannedOrderIntentService } from '../src/services/plannedOrderIntent.ts';
import { PlannedContactPreferenceService } from '../src/services/plannedContactPreference.ts';

let t: T, intents: PlannedOrderIntentService, contact: PlannedContactPreferenceService;
let owner: {id:string;token:string}, driver: typeof owner, outsider: typeof owner, vehicle: string, qr: string;
const code = (c: string) => (e: any) => e?.code === c;
const window = {start:'2026-12-02T10:00+03:00',end:'2026-12-02T12:00+03:00',timeZone:'Europe/Moscow'};
before(async () => {
  t=await setup();
  // Explicit test-only application of the inactive schema candidate.
  await t.db.exec(await readFile(new URL('../../docs/sql/planned_contact_preference_candidate.sql',import.meta.url),'utf8'));
  owner=await t.login('+79997812001');
  driver=await t.login('+79997812002');
  outsider=await t.login('+79997812003');
  vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А124АА178'},owner.token)).id;
  qr=ok(await t.api('GET','/api/fleet',undefined,owner.token)).cars[0].qrCode;
  ok(await t.api('POST',`/api/qr/${qr}/join`,{},driver.token));
  intents=new PlannedOrderIntentService(t.db,t.clock.now);
  contact=new PlannedContactPreferenceService(t.db,t.clock.now);
});
after(()=>t?.close());
const create=(key:string)=>intents.request(driver,{vehicleId:vehicle,service:'electric',startsAt:'2026-12-03T08:00:00Z',endsAt:'2026-12-03T10:00:00Z',requestKey:key});
async function counts(){
  return Promise.all(['orders','payments','order_dispatch','performer_time_reservations','planned_order_intent_events'].map(async table=>(await t.db.one<{n:number}>('select count(*)::int as n from '+table))!.n));
}
test('concurrent exact replay, shared revision, old-key acknowledgement and no side effects',async()=>{
  const intent=await create('contact_intent_001');
  const baseline=await counts();
  assert.equal((await contact.read(owner.id,intent.id)).revision,0);
  const a={expectedRevision:0,requestId:'contact-001',window};
  const both=await Promise.all([contact.change(driver.id,intent.id,a),contact.change(driver.id,intent.id,a)]);
  assert.deepEqual(both.map(x=>x.replay).sort(),[false,true]);
  await assert.rejects(contact.change(owner.id,intent.id,{...a,requestId:'contact-002'}),code('contact_stale'));
  const b=await contact.change(owner.id,intent.id,{expectedRevision:1,requestId:'contact-001',window:null});
  assert.equal(b.revision,2);
  assert.equal(b.advice.kind,'none');
  const replay=await contact.change(driver.id,intent.id,a);
  assert.equal(replay.appliedRevision,1);assert.equal(replay.revision,2);assert.equal(replay.advice.kind,'none');
  await assert.rejects(contact.change(driver.id,intent.id,{...a,window:null}),code('contact_request_conflict'));
  assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from planned_contact_preference_revisions where intent_id=$1',[intent.id]))!.n,2);
  assert.deepEqual(await counts(),baseline);
});
test('unknown actor, rejected intent and loss of fleet permission deny access or edits',async()=>{
  const intent=await create('contact_intent_002');
  const change={expectedRevision:0,requestId:'contact-003',window};
  await assert.rejects(contact.read(outsider.id,intent.id),code('not_found'));
  ok(await t.api('PUT','/api/fleet',{allow:{repair:false}},owner.token));
  try{await assert.rejects(contact.change(driver.id,intent.id,change),code('forbidden'));}
  finally{ok(await t.api('PUT','/api/fleet',{allow:{repair:true}},owner.token));}
  await intents.decide(owner,intent.id,1,false);
  assert.equal((await contact.read(owner.id,intent.id)).editable,false);
  await assert.rejects(contact.change(owner.id,intent.id,change),code('contact_closed'));
});
test('current vehicle access, not historical authorship, controls read and replay',async()=>{
  const intent=await create('contact_intent_003');
  const change={expectedRevision:0,requestId:'contact-004',window};
  await contact.change(driver.id,intent.id,change);
  ok(await t.api('POST',`/api/qr/${qr}/join`,{},outsider.token));
  await assert.rejects(contact.read(driver.id,intent.id),code('forbidden'));
  await assert.rejects(contact.change(driver.id,intent.id,change),code('forbidden'));
  await assert.rejects(contact.read(outsider.id,intent.id),code('not_found'));
  assert.equal((await contact.read(owner.id,intent.id)).revision,1);
});
