import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {createPlannedOrderDueAudit} from '../src/services/plannedOrderDueAudit.ts';

test('scheduled queue audit is opt-in and reports due rows without changing the order, reserve or money',async()=>{
  const t=await setup({plannedVisitPilotEnabled:true});
  try{
    const owner=await t.login('+79997812901'),master=await t.login('+79997812902','master');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',name:'Мастер',specialties:['electric']},master.token));
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А127АА178'},owner.token)).id;
    const root='/api/planned-visits/negotiations',intents='/api/planned-visits/intents';
    ok(await t.api('PUT','/api/my-performers/'+master.id,{pref:'fav'},owner.token));
    const audit=createPlannedOrderDueAudit(t.db,t.app.orders,t.app.offers,t.clock.now,true)!;
    assert.equal(createPlannedOrderDueAudit(t.db,t.app.orders,t.app.offers,t.clock.now,false),null);
    assert.deepEqual((await audit.scan()).items,[]);
    await assert.rejects(audit.scan(0),RangeError);
    await assert.rejects(audit.scan(101),RangeError);
    await assert.rejects(audit.scan(1,{activationAt:'bad',orderId:'bad'}),RangeError);
    const base=t.clock.now().getTime();
    const iso=(h:number)=>new Date(base+h*3600000).toISOString();
    const site={regionId:'spb',zoneId:'spb',address:'Санкт-Петербург, тестовый адрес',tier:'eco'};
    async function fixture(n:number,h:number){
      const time={startsAt:iso(h),endsAt:iso(h+1)};
      const intent=ok(await t.api('POST',intents,{vehicleId:car,service:'electric',requestKey:'due_audit_intent_00'+n,...time},owner.token));
      ok(await t.api('POST',intents+'/'+intent.id+'/decision',{version:intent.version,allow:true},owner.token));
      const proposed=ok(await t.api('POST',root,{intentId:intent.id,performerId:master.id,requestKey:'due_audit_request_00'+n},owner.token));
      const path=root+'/'+proposed.id;
      const selected=ok(await t.api('POST',path+'/select',{version:1,...time},master.token));
      const version=selected.version;
      const quote=ok(await t.api('POST',path+'/estimate',{version,site},owner.token));
      ok(await t.api('POST',path+'/estimate/acknowledge',{version,quoteId:quote.quoteId},owner.token));
      const description='Проверить электрооборудование';
      const scope=ok(await t.api('POST',path+'/scope',{version,quoteId:quote.quoteId,description},owner.token));
      ok(await t.api('POST',path+'/scope/decision',{version,scopeId:scope.scopeId,accept:true},master.token));
      const empty=ok(await t.api('GET',path+'/price?version='+version,undefined,master.token));
      const price=ok(await t.api('POST',path+'/price',{version,scopeId:scope.scopeId,callOut:empty.limits.usual,
        buffers:{prepMinutes:empty.minPrep,travelMinutes:30,afterMinutes:20}},master.token));
      ok(await t.api('POST',path+'/price/review',{version,priceId:price.priceId},owner.token));
      const schedule=price.proposal.interval;
      // Disposable test database only: deliberately no production checkout,
      // provider operation or proof of financial consent.
      const id=await t.db.tx(async q=>{
        const order=(await q.one<{id:string}>(`insert into orders
          (client_id,created_by,vehicle_id,service,is_sos,performer_id,status,description,address,zone_id,
          tier,night,estimate,call_out_amount,client_fee_pct,payment_method,location_region)
          values($1,$1,$2,'electric',false,$3,'scheduled',$4,$5,$6,$7,$8,$9::jsonb,$10,$11,'online',$12) returning id`,
          [owner.id,car,master.id,description,site.address,site.zoneId,site.tier,quote.snapshot.tariff.night,
            JSON.stringify({...quote.snapshot.tariff,hour:price.proposal.amount.hour}),price.proposal.amount.callOut,price.proposal.feePct,site.regionId]))!;
        await q.query(`update performer_time_reservations set order_id=$2,status='confirmed',starts_at=$3,ends_at=$4,
          decided_by=$5,decision_at=$6,agreement_version=agreement_version+1 where id=$1`,
          [proposed.id,order.id,schedule.startsAt,schedule.endsAt,owner.id,t.clock.now()]);
        await q.query(`insert into planned_order_schedules(order_id,reservation_id,price_id,work_starts_at,work_ends_at,activation_at,reserved_until)
          values($1,$2,$3,$4,$5,$6,$7)`,[order.id,proposed.id,price.priceId,time.startsAt,time.endsAt,schedule.startsAt,schedule.endsAt]);
        return order.id;
      });
      return {id,schedule};
    }
    const a=await fixture(1,10),b=await fixture(2,30);
    assert.deepEqual((await audit.scan()).items,[]);
    t.clock.set(a.schedule.startsAt);
    const first=await audit.scan();
    assert.deepEqual(first.items.map(x=>x.orderId),[a.id]);
    assert.equal(first.items[0].state,'review_required');
    assert.equal(first.items[0].mayActivate,false);
    assert.ok(first.items[0].blockers.includes('live_payment_unverified'));
    assert.ok(first.items[0].blockers.includes('release_unavailable'));
    assert.ok(!first.items[0].blockers.includes('reservation_changed'));
    assert.ok(!first.items[0].blockers.includes('authority_changed'));
    assert.equal(first.livePaymentVerified,false);
    t.clock.set(b.schedule.startsAt);
    const page=await audit.scan(1);
    assert.equal(page.items[0].orderId,a.id);
    assert.ok(page.items[0].blockers.includes('slot_expired'));
    assert.ok(page.next);
    const second=await audit.scan(1,page.next);
    assert.deepEqual(second.items.map(x=>x.orderId),[b.id]);
    assert.equal(second.next,null);
    ok(await t.api('PUT','/api/my-performers/'+master.id,{pref:'hide'},owner.token));
    const revoked=await audit.scan(1,page.next);
    assert.ok(revoked.items[0].blockers.includes('authority_changed'));
    assert.equal(revoked.items[0].mayActivate,false);
    assert.deepEqual((await t.db.query<{status:string}>('select status from orders order by id')).map(x=>x.status),['scheduled','scheduled']);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from performer_time_reservations where status='confirmed'"))!.n,2);
    for(const table of ['payments','order_dispatch','order_events'])
      assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from '+table))!.n,0);
  }finally{await t.close();}
});
