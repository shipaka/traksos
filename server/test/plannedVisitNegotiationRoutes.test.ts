import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {ReservationAgreement} from '../src/services/reservationAgreement.ts';
const root='/api/planned-visits/negotiations';
const intents='/api/planned-visits/intents';
test('negotiations are absent by default',async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79997812101');
    assert.equal((await t.api('GET',root,undefined,owner.token)).status,404);
  }finally{await t.close();}
});
test('pilot negotiates exact revisions without booking, charging or exposing other participants',async()=>{
  const t=await setup({plannedVisitPilotEnabled:true});
  try{
    const owner=await t.login('+79997812102'),driver=await t.login('+79997812103'),
      master=await t.login('+79997812104','master'),other=await t.login('+79997812105','master');
    for(const u of [master,other])ok(await t.api('PUT','/api/performer/profile',{kind:'master',name:'Мастер',specialties:['electric']},u.token));
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А125АА178'},owner.token)).id;
    const qr=ok(await t.api('GET','/api/fleet',undefined,owner.token)).cars[0].qrCode;
    ok(await t.api('POST','/api/qr/'+qr+'/join',{},driver.token));
    const iso=(h:number)=>new Date(t.clock.now().getTime()+h*3600000).toISOString();
    const time={startsAt:iso(48),endsAt:iso(50)};
    const row=ok(await t.api('POST',intents,{vehicleId:car,service:'electric',requestKey:'planned_neg_intent_001',...time},driver.token));
    const body={intentId:row.id,performerId:master.id,requestKey:'planned_neg_request_001'};
    assert.equal((await t.api('POST',root,body,owner.token)).status,409);
    ok(await t.api('POST',intents+'/'+row.id+'/decision',{version:1,allow:true},owner.token));
    const candidatePath=root+'/candidates/'+row.id;
    assert.equal(ok(await t.api('GET',candidatePath,undefined,owner.token)).items.length,0);
    assert.equal((await t.api('POST',root,body,owner.token)).status,403);
    ok(await t.api('PUT','/api/my-performers/'+master.id,{pref:'fav'},owner.token));
    ok(await t.api('PUT','/api/my-performers/'+other.id,{pref:'hide'},owner.token));
    const candidates=ok(await t.api('GET',candidatePath,undefined,owner.token));
    assert.deepEqual(candidates.items.map((x:any)=>x.id),[master.id]);
    assert.equal(candidates.availabilityVerified,false);assert.equal(candidates.items[0].favorite,true);
    assert.equal(candidates.items[0].phone,undefined);assert.equal(candidates.items[0].schedule,undefined);
    assert.equal((await t.api('GET',candidatePath,undefined,master.token)).status,403);
    assert.equal(ok(await t.api('GET','/api/me',undefined,master.token)).plannedVisitNegotiationEnabled,true);
    const tables=['orders','payments','order_dispatch'];
    const counts=()=>Promise.all(tables.map(async name=>(await t.db.one<{n:number}>('select count(*)::int as n from '+name))!.n));
    const baseline=await counts();
    assert.equal((await t.api('GET',root)).status,401);
    const proposed=ok(await t.api('POST',root,body,owner.token));
    assert.equal(proposed.status,'proposed');assert.equal(proposed.version,1);
    assert.equal(proposed.bookingConfirmed,false);assert.equal(proposed.orderCreated,false);
    assert.equal(proposed.request_key,undefined);assert.equal(proposed.client_id,undefined);
    assert.deepEqual(ok(await t.api('POST',root,body,owner.token)),proposed);
    assert.equal(ok(await t.api('GET',root,undefined,owner.token)).items[0].side,'owner');
    assert.equal(ok(await t.api('GET',root,undefined,master.token)).items[0].side,'performer');
    assert.equal(ok(await t.api('GET',root+'?side=owner',undefined,master.token)).items.length,0);
    assert.equal(ok(await t.api('GET',root+'?side=performer',undefined,owner.token)).items.length,0);
    assert.equal(ok(await t.api('GET',candidatePath,undefined,owner.token)).items.length,0);
    assert.equal(ok(await t.api('GET',root,undefined,other.token)).items.length,0);
    assert.equal((await t.api('GET',root+'?page=1&page=2',undefined,owner.token)).status,400);
    assert.equal((await t.api('GET',root+'?page=10001',undefined,owner.token)).status,400);
    const next={version:1,startsAt:iso(49),endsAt:iso(51)};
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/select',next,other.token)).status,403);
    const selected=ok(await t.api('POST',root+'/'+proposed.id+'/select',next,master.token));
    assert.equal(selected.status,'selected');assert.equal(selected.version,2);
    assert.equal(new Date(selected.startsAt).toISOString(),next.startsAt);
    assert.deepEqual(ok(await t.api('POST',root+'/'+proposed.id+'/select',next,master.token)),selected);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/select',{...next,startsAt:iso(50)},master.token)).status,409);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/confirm',{version:2},owner.token)).status,404);
    assert.equal(await t.app.orders.hasUpcomingReservation(t.db,master.id),false);
    const cancel={version:2,reason:'Выезд больше не требуется'};
    const cancelled=ok(await t.api('POST',root+'/'+proposed.id+'/cancel',cancel,owner.token));
    assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.version,3);
    assert.deepEqual(ok(await t.api('POST',root+'/'+proposed.id+'/cancel',cancel,owner.token)),cancelled);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/cancel',cancel,master.token)).status,409);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/cancel',{...cancel,reason:'Другая причина'},owner.token)).status,409);
    const generic=await new ReservationAgreement(t.db,t.app.orders,t.clock.now).request(owner,master.id,time,'planned_neg_generic_001');
    assert.equal((await t.api('POST',root+'/'+generic.id+'/select',next,master.token)).status,404);
    assert.equal((await t.api('POST',root+'/'+generic.id+'/cancel',{...cancel,version:1},owner.token)).status,404);
    assert.equal(ok(await t.api('GET',root,undefined,master.token)).items.length,1);
    assert.deepEqual(await counts(),baseline);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from performer_time_reservation_events where reservation_id=$1",[proposed.id]))!.n,3);
  }finally{await t.close();}
});
