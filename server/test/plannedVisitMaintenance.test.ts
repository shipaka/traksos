import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {ReservationAgreement} from '../src/services/reservationAgreement.ts';
import {ReservationAlerts} from '../src/services/reservationAlerts.ts';
const intents='/api/planned-visits/intents',root='/api/planned-visits/negotiations';
test('maintenance is unavailable without explicit pilot opt-in',async()=>{
  const t=await setup();
  try{assert.equal(t.app.plannedVisitMaintenance,null);}
  finally{await t.close();}
});
test('linked maintenance expires, persists and isolates alerts; no order or payment writes',async()=>{
  const t=await setup({plannedVisitPilotEnabled:true});
  try{
    const owner=await t.login('+79997812201'),driver=await t.login('+79997812202'),
      master=await t.login('+79997812203','master'),other=await t.login('+79997812204');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',name:'Мастер',specialties:['electric']},master.token));
    ok(await t.api('PUT','/api/my-performers/'+master.id,{pref:'fav'},owner.token));
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А126АА178'},owner.token)).id;
    const qr=ok(await t.api('GET','/api/fleet',undefined,owner.token)).cars[0].qrCode;
    ok(await t.api('POST','/api/qr/'+qr+'/join',{},driver.token));
    const iso=(h:number)=>new Date(t.clock.now().getTime()+h*3600000).toISOString();
    async function create(n:number,from:number){
      const time={startsAt:iso(from),endsAt:iso(from+1)};
      const intent=ok(await t.api('POST',intents,{vehicleId:car,service:'electric',requestKey:'alert_intent_000'+n,...time},driver.token));
      ok(await t.api('POST',intents+'/'+intent.id+'/decision',{version:1,allow:true},owner.token));
      return ok(await t.api('POST',root,{intentId:intent.id,performerId:master.id,requestKey:'alert_linked_000'+n},owner.token));
    }
    const inbox=(id:string)=>t.db.query<{user_id:string;body:string;data:unknown}>("select user_id,body,data from notifications where kind='reservation' and data->>'reservationId'=$1 order by id",[id]);
    const tick=t.app.plannedVisitMaintenance!;
    const legacy=await new ReservationAgreement(t.db,t.app.orders,t.clock.now).request(owner,master.id,{startsAt:iso(1),endsAt:iso(2)},'alert_legacy_0001');
    const a=await create(1,2);
    const first=tick.tick(),second=tick.tick();
    assert.equal(first,second);
    assert.deepEqual(await first,{expiredProposals:0,expiredMoves:0,reviewRequired:0,storedAlerts:1});
    assert.equal((await inbox(a.id))[0].user_id,master.id);
    assert.equal((await inbox(legacy.id)).length,0);
    assert.equal((await tick.tick()).storedAlerts,0);
    const selected=ok(await t.api('POST',root+'/'+a.id+'/select',{version:1,startsAt:a.startsAt,endsAt:a.endsAt},master.token));
    assert.equal(selected.version,2);
    assert.equal((await tick.tick()).storedAlerts,1);
    assert.equal((await inbox(a.id))[1].user_id,owner.id);
    assert.ok((await inbox(a.id))[1].body.includes('не бронь'));
    const b=await create(2,1);
    t.clock.set(b.startsAt);
    const expired=await tick.tick();
    assert.equal(expired.expiredProposals,1);assert.equal(expired.storedAlerts,2);
    assert.deepEqual((await inbox(b.id)).map(x=>x.user_id).sort(),[master.id,owner.id].sort());
    assert.ok((await inbox(b.id)).every(x=>x.body.includes('истекло')));
    assert.equal((await t.db.one<{status:string}>('select status from performer_time_reservations where id=$1',[legacy.id]))!.status,'proposed');
    assert.equal((await new ReservationAlerts(t.db,t.app.notifier,t.clock.now).flush()),0); // expired legacy request only
    const blocked=await create(3,5);
    ok(await t.api('PUT','/api/my-performers/'+master.id,{pref:'hide'},owner.token));
    assert.equal((await tick.tick()).storedAlerts,0);
    assert.equal((await inbox(blocked.id)).length,0);
    ok(await t.api('PUT','/api/my-performers/'+master.id,{pref:'fav'},owner.token));
    const retry=await create(4,5);
    await t.db.exec("alter table notifications add constraint test_planned_alert_failure check (kind<>'reservation') not valid");
    try{
      await assert.rejects(tick.tick());
      assert.equal((await inbox(retry.id)).length,0);
      assert.equal((await t.db.one<{handled_at:string|null}>('select handled_at from performer_reservation_alerts where reservation_id=$1',[retry.id]))!.handled_at,null);
    }finally{await t.db.exec('alter table notifications drop constraint test_planned_alert_failure');}
    assert.equal((await tick.tick()).storedAlerts,1);
    assert.equal((await inbox(retry.id)).length,1);
    const c=await create(5,5);
    ok(await t.api('POST','/api/fleet/vehicles/'+car+'/new-qr',{},owner.token));
    assert.equal((await tick.tick()).storedAlerts,0);
    assert.equal((await inbox(c.id)).length,0);
    assert.equal((await t.db.one<{outcome:string}>('select outcome from performer_reservation_alerts where reservation_id=$1',[c.id]))!.outcome,'obsolete');
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from notifications where kind='reservation' and user_id=$1",[other.id]))!.n,0);
    for(const table of ['orders','payments','order_dispatch'])assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from '+table))!.n,0);
    assert.equal(await t.app.orders.hasUpcomingReservation(t.db,master.id),false);
  }finally{await t.close();}
});
