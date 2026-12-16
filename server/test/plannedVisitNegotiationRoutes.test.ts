import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {ReservationAgreement} from '../src/services/reservationAgreement.ts';
import {createServer,type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createApp} from '../src/app.ts';
import {config} from '../src/config.ts';
import type {Queryable} from '../src/db/index.ts';
const root='/api/planned-visits/negotiations';
const intents='/api/planned-visits/intents';
test('negotiations are absent by default',async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79997812101');
    assert.equal((await t.api('GET',root,undefined,owner.token)).status,404);
  }finally{await t.close();}
});
test('pilot keeps negotiation separate and the sandbox confirms exactly one slot without charging',async()=>{
  const t=await setup({plannedVisitPilotEnabled:true});
  let labServer:Server|undefined;
  const oldSandbox=config.sandboxInstance;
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
    const checkPath=root+'/'+proposed.id+'/time-check?version=';
    assert.equal((await t.api('GET',checkPath+'1',undefined,owner.token)).status,409);
    assert.equal((await t.api('GET',checkPath+'1',undefined,other.token)).status,403);
    assert.equal((await t.api('GET',checkPath+'1',undefined,driver.token)).status,403);
    assert.equal((await t.api('GET',checkPath+'1')).status,401);
    const book=await t.db.one<{id:string}>(`insert into performer_time_reservations
      (performer_id,client_id,starts_at,ends_at,status,decided_by,decision_at)
      values($1,$2,$3,$4,'confirmed',$2,$5) returning id`,[master.id,owner.id,iso(48),iso(50),t.clock.now()]);
    const events=()=>t.db.query<{event_type:string}>('select event_type from performer_time_reservation_events where reservation_id=$1 order by id',[proposed.id]);
    const beforeEvents=await events();
    const collision=await t.api('POST',root+'/'+proposed.id+'/select',next,master.token);
    assert.equal(collision.status,409);
    assert.equal(collision.body.error,'reservation_overlap');
    assert.deepEqual(await events(),beforeEvents);
    assert.equal(ok(await t.api('GET',root,undefined,owner.token)).items[0].version,1);
    // Ends exactly at the proposed start: a half-open calendar interval is not a collision.
    await t.db.query('update performer_time_reservations set ends_at=$2 where id=$1',[book!.id,next.startsAt]);
    const selected=ok(await t.api('POST',root+'/'+proposed.id+'/select',next,master.token));
    const status=ok(await t.api('GET',checkPath+'2',undefined,owner.token));
    assert.deepEqual(status,{kind:'planned_time_check',reservationId:proposed.id,version:2,...{startsAt:next.startsAt,endsAt:next.endsAt},
      checkedAt:t.clock.now().toISOString(),overlap:false,activeJob:false,availabilityVerified:false,slotReserved:false});
    assert.deepEqual(ok(await t.api('GET',checkPath+'2',undefined,master.token)),status);
    assert.equal((await t.api('GET',checkPath+'1',undefined,owner.token)).status,409);
    assert.equal((await t.api('GET',checkPath+'2&version=2',undefined,owner.token)).status,400);
    await t.db.query("update performer_time_reservations set status='cancelled',cancelled_at=$2,cancellation_reason='Проверили календарь' where id=$1",[book!.id,t.clock.now()]);
    assert.equal(selected.status,'selected');assert.equal(selected.version,2);
    assert.equal(new Date(selected.startsAt).toISOString(),next.startsAt);
    assert.deepEqual(ok(await t.api('POST',root+'/'+proposed.id+'/select',next,master.token)),selected);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/select',{...next,startsAt:iso(50)},master.token)).status,409);
    const estimatePath=root+'/'+proposed.id+'/estimate';
    const site={regionId:'spb',zoneId:'spb',address:'Санкт-Петербург, тестовый адрес',tier:'eco'};
    const input={version:2,site};
    assert.equal((await t.api('POST',estimatePath,input,driver.token)).status,403);
    assert.equal((await t.api('POST',estimatePath,input,master.token)).status,403);
    assert.equal((await t.api('POST',estimatePath,input,other.token)).status,403);
    assert.equal((await t.api('POST',estimatePath,{...input,version:1},owner.token)).status,409);
    assert.equal((await t.api('POST',estimatePath,{...input,site:{...site,address:'Москва, Тверская'}},owner.token)).status,400);
    const [q1,q2]=await Promise.all([t.api('POST',estimatePath,input,owner.token),t.api('POST',estimatePath,input,owner.token)]);
    const quote=ok(q1);assert.deepEqual(ok(q2),quote);
    assert.equal(quote.kind,'planned_estimate');assert.equal(quote.reservationId,proposed.id);
    assert.equal(quote.snapshot.callOutWithFee,quote.snapshot.tariff.callOut+quote.snapshot.clientFee);
    assert.equal(quote.snapshot.preliminary,true);
    assert.equal(quote.financialConsent,false);assert.equal(quote.bookingConfirmed,false);assert.equal(quote.orderCreated,false);
    const ackBody={version:2,quoteId:quote.quoteId};
    const ack=ok(await t.api('POST',estimatePath+'/acknowledge',ackBody,owner.token));
    assert.equal(ack.acknowledged,true);assert.equal(ack.financialConsent,false);assert.equal(ack.orderCreated,false);
    assert.deepEqual(ack.snapshot,quote.snapshot);
    assert.deepEqual(ok(await t.api('POST',estimatePath+'/acknowledge',ackBody,owner.token)),ack);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from planned_reservation_estimates where reservation_id=$1',[proposed.id]))!.n,1);
    const scopePath=root+'/'+proposed.id+'/scope',readScope=scopePath+'?version=2';
    const share={version:2,quoteId:quote.quoteId,description:'Проверить электрооборудование'};
    assert.equal(ok(await t.api('GET',readScope,undefined,master.token)).kind,'planned_scope_empty');
    assert.equal((await t.api('POST',scopePath,share,master.token)).status,403);
    assert.equal((await t.api('GET',readScope,undefined,other.token)).status,403);
    const [sc1,sc2]=await Promise.all([t.api('POST',scopePath,share,owner.token),t.api('POST',scopePath,share,owner.token)]);
    const scope=ok(sc1);assert.deepEqual(ok(sc2),scope);
    assert.equal(scope.decision,'pending');assert.equal(scope.bookingConfirmed,false);
    assert.equal(scope.capacity.availabilityVerified,false);assert.equal(scope.capacity.slotReserved,false);
    assert.deepEqual(ok(await t.api('GET',readScope,undefined,master.token)),scope);
    assert.equal((await t.api('POST',scopePath,{...share,description:'Другая задача'},owner.token)).status,409);
    const decision={version:2,scopeId:scope.scopeId,accept:true};
    const overlap=await t.db.one<{id:string}>(`insert into performer_time_reservations
      (performer_id,client_id,starts_at,ends_at,status,decided_by,decision_at)
      values($1,$2,$3,$4,'confirmed',$2,$5) returning id`,[master.id,owner.id,next.startsAt,next.endsAt,t.clock.now()]);
    assert.equal(ok(await t.api('GET',readScope,undefined,master.token)).capacity.overlap,true);
    assert.equal(ok(await t.api('GET',checkPath+'2',undefined,owner.token)).overlap,true);
    // A replay of an already accepted exact revision remains idempotent.
    assert.deepEqual(ok(await t.api('POST',root+'/'+proposed.id+'/select',next,master.token)),selected);
    assert.equal((await t.api('POST',scopePath+'/decision',decision,master.token)).status,409);
    await t.db.query("update performer_time_reservations set status='cancelled',cancelled_at=$2,cancellation_reason='Тест конфликта завершён' where id=$1",[overlap!.id,t.clock.now()]);
    const accepted=ok(await t.api('POST',scopePath+'/decision',decision,master.token));
    assert.equal(accepted.decision,'accepted');assert.equal(accepted.financialConsent,false);
    assert.deepEqual(ok(await t.api('POST',scopePath+'/decision',decision,master.token)),accepted);
    assert.equal((await t.api('POST',scopePath+'/decision',{...decision,accept:false},master.token)).status,409);
    assert.equal(ok(await t.api('GET',readScope,undefined,owner.token)).decision,'accepted');
    await t.app.plannedVisitMaintenance!.tick();
    const scopeAlerts=await t.db.query<{event_type:string;outcome:string}>(`select e.event_type,a.outcome from performer_reservation_alerts a
      join performer_time_reservation_events e on e.id=a.event_id
      where a.reservation_id=$1 and e.event_type in ('planned_scope_shared','planned_scope_accepted') order by e.id`,[proposed.id]);
    assert.deepEqual(scopeAlerts,[{event_type:'planned_scope_shared',outcome:'obsolete'},{event_type:'planned_scope_accepted',outcome:'stored'}]);
    const notice=await t.db.query<{body:string;data:unknown}>("select body,data from notifications where kind='reservation' and data->>'reservationId'=$1",[proposed.id]);
    assert.ok(!JSON.stringify(notice).includes(share.description));assert.ok(!JSON.stringify(notice).includes(site.address));
    const pricePath=root+'/'+proposed.id+'/price',readPrice=pricePath+'?version=2';
    const emptyPrice=ok(await t.api('GET',readPrice,undefined,master.token));
    assert.equal(emptyPrice.kind,'planned_price_empty');assert.equal(emptyPrice.scopeId,scope.scopeId);
    const priceBody={version:2,scopeId:scope.scopeId,callOut:emptyPrice.limits.usual,
      buffers:{prepMinutes:emptyPrice.minPrep,travelMinutes:30,afterMinutes:20}};
    assert.equal((await t.api('POST',pricePath,priceBody,owner.token)).status,403);
    assert.equal((await t.api('GET',readPrice,undefined,other.token)).status,403);
    assert.equal((await t.api('POST',pricePath,{...priceBody,callOut:emptyPrice.limits.ceil+1},master.token)).status,400);
    assert.equal((await t.api('POST',pricePath,{...priceBody,buffers:{...priceBody.buffers,travelMinutes:0}},master.token)).status,400);
    // Ends exactly at the chosen service start: the old unbuffered check
    // sees no overlap, but travel/preparation must conflict.
    const beforeStart=new Date(Date.parse(next.startsAt)-20*60000).toISOString();
    const bufferConflict=await t.db.one<{id:string}>(`insert into performer_time_reservations
      (performer_id,client_id,starts_at,ends_at,status,decided_by,decision_at)
      values($1,$2,$3,$4,'confirmed',$2,$5) returning id`,[master.id,owner.id,beforeStart,next.startsAt,t.clock.now()]);
    assert.equal(ok(await t.api('GET',readScope,undefined,master.token)).capacity.overlap,false);
    assert.equal((await t.api('POST',pricePath,priceBody,master.token)).status,409);
    await t.db.query("update performer_time_reservations set status='cancelled',cancelled_at=$2,cancellation_reason='Тест буферов завершён' where id=$1",[bufferConflict!.id,t.clock.now()]);
    const [price1,price2]=await Promise.all([t.api('POST',pricePath,priceBody,master.token),t.api('POST',pricePath,priceBody,master.token)]);
    const price=ok(price1);assert.deepEqual(ok(price2),price);
    assert.equal(price.proposal.interval.startsAt,new Date(Date.parse(next.startsAt)-(emptyPrice.minPrep+30)*60000).toISOString());
    assert.equal(price.proposal.interval.endsAt,new Date(Date.parse(next.endsAt)+20*60000).toISOString());
    assert.equal(price.proposal.amount.callOutWithFee,price.proposal.amount.callOut+price.proposal.amount.clientFee);
    assert.equal(price.reviewed,false);assert.equal(price.capacity.slotReserved,false);
    assert.equal((await t.api('POST',pricePath,{...priceBody,buffers:{...priceBody.buffers,afterMinutes:21}},master.token)).status,409);
    const review={version:2,priceId:price.priceId};
    assert.equal((await t.api('POST',pricePath+'/review',review,master.token)).status,403);
    const readinessPath=root+'/'+proposed.id+'/checkout-readiness?version=2&priceId='+price.priceId;
    assert.equal((await t.api('GET',readinessPath,undefined,master.token)).status,403);
    assert.equal((await t.api('GET',readinessPath,undefined,driver.token)).status,403);
    assert.equal((await t.api('GET',readinessPath+'&version=2',undefined,owner.token)).status,400);
    const preReview=ok(await t.api('GET',readinessPath,undefined,owner.token));
    assert.ok(preReview.blockers.includes('price_review_required'));
    assert.equal(preReview.canCreateOrder,false);
    assert.equal(preReview.livePaymentReady,false);
    assert.equal(preReview.driverOrigin,true);
    await t.db.query("update users set fleet=jsonb_set(fleet,'{mode}',to_jsonb('approve'::text),true) where id=$1",[owner.id]);
    assert.equal(ok(await t.api('GET',readinessPath,undefined,owner.token)).approvalReason,'всё через владельца');
    const reviewed=ok(await t.api('POST',pricePath+'/review',review,owner.token));
    assert.equal(reviewed.reviewed,true);assert.equal(reviewed.financialConsent,false);
    const readiness=ok(await t.api('GET',readinessPath,undefined,owner.token));
    assert.equal(readiness.kind,'planned_checkout_readiness');
    assert.equal(readiness.priceId,price.priceId);
    assert.ok(!readiness.blockers.includes('price_review_required'));
    for(const blocker of ['financial_consent_required','live_payment_unavailable','scheduled_checkout_unreleased'])
      assert.ok(readiness.blockers.includes(blocker));
    for(const flag of ['financialConsent','bookingConfirmed','orderCreated','canCreateOrder','livePaymentReady'])
      assert.equal(readiness[flag],false);
    // Warm normal settings cache, then change tariff through a separate DB
    // session. Checkout reads the canonical transactional snapshot instead.
    await t.app.settings.all();
    await t.db.query("insert into settings(key,value) values('fees','{\"clientFeePct\":7}'::jsonb) on conflict(key) do update set value=excluded.value");
    try{assert.equal((await t.api('GET',readinessPath,undefined,owner.token)).status,409);}
    finally{await t.db.query("delete from settings where key='fees'");}

    assert.equal(reviewed.orderCreated,false);assert.equal(reviewed.bookingConfirmed,false);
    assert.deepEqual(ok(await t.api('POST',pricePath+'/review',review,owner.token)),reviewed);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from planned_visit_scope_prices where scope_id=$1',[scope.scopeId]))!.n,1);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/confirm',{version:2},owner.token)).status,404);
    assert.equal(await t.app.orders.hasUpcomingReservation(t.db,master.id),false);
    // Synthetic DB-only fixtures; every transaction deliberately rolls back.
    // These are NOT a checkout API or evidence of payment authorization.
    const schedule=price.proposal.interval;
    async function insertScheduled(q:Queryable,withSchedule=true,wrongAmount=false){
      const o=(await q.one<{id:string}>(`insert into orders
        (client_id,created_by,vehicle_id,service,is_sos,performer_id,status,description,address,zone_id,
          tier,night,estimate,call_out_amount,client_fee_pct,payment_method,location_region)
        values($1,$2,$3,'electric',false,$4,'scheduled',$5,$6,$7,$8,$9,$10::jsonb,$11,$12,'online',$13)
        returning id`,[owner.id,driver.id,car,master.id,share.description,site.address,site.zoneId,site.tier,
          quote.snapshot.tariff.night,JSON.stringify({...quote.snapshot.tariff,hour:price.proposal.amount.hour}),
          price.proposal.amount.callOut+(wrongAmount?1:0),price.proposal.feePct,site.regionId]))!;
      if(withSchedule){
        await q.query(`update performer_time_reservations set order_id=$2,status='confirmed',
          starts_at=$3,ends_at=$4,decided_by=$5,decision_at=$6,agreement_version=agreement_version+1
          where id=$1`,[proposed.id,o.id,schedule.startsAt,schedule.endsAt,owner.id,t.clock.now()]);
        await q.query(`insert into planned_order_schedules
          (order_id,reservation_id,price_id,work_starts_at,work_ends_at,activation_at,reserved_until)
          values($1,$2,$3,$4,$5,$6,$7)`,[o.id,proposed.id,price.priceId,next.startsAt,next.endsAt,schedule.startsAt,schedule.endsAt]);
      }
      await q.query('set constraints all immediate');
      return o;
    }
    const integrityError=(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='23514';
    await assert.rejects(t.db.tx(q=>insertScheduled(q,false)),integrityError);
    await assert.rejects(t.db.tx(q=>insertScheduled(q,true,true)),integrityError);
    const rollback=new Error('rollback synthetic scheduled order');
    await assert.rejects(t.db.tx(async q=>{
      const o=await insertScheduled(q);
      assert.equal((await q.one<{status:string}>('select status from orders where id=$1',[o.id]))!.status,'scheduled');
      assert.equal(await t.app.orders.hasUpcomingReservation(q,master.id),true);
      assert.equal(await t.app.orders.busyWith(q,master.id,null),false);
      await q.query('savepoint no_dispatch');
      await assert.rejects(q.query("insert into order_dispatch(order_id,performer_id,rank,status) values($1,$2,1,'queued')",[o.id,master.id]),integrityError);
      await q.query('rollback to savepoint no_dispatch');
      await q.query('savepoint no_legacy_transition');
      await assert.rejects(q.query("update orders set status='accepted' where id=$1",[o.id]),integrityError);
      await q.query('rollback to savepoint no_legacy_transition');
      await q.query('savepoint no_detached_reserve');
      await assert.rejects(q.query("update performer_time_reservations set status='cancelled',cancelled_at=$2,cancellation_reason='Недопустимый обход' where id=$1",[proposed.id,t.clock.now()]),integrityError);
      await q.query('rollback to savepoint no_detached_reserve');
      throw rollback;
    }),e=>e===rollback);
    assert.deepEqual(await counts(),baseline);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from planned_order_schedules'))!.n,0);
    assert.equal(await t.app.orders.hasUpcomingReservation(t.db,master.id),false);
    // Internal preparation is separate from both price review and order creation.
    const svc=new ReservationAgreement(t.db,t.app.orders,t.clock.now);
    const draftKey='planned_checkout_draft_001';
    const draft=(actor=owner,key=draftKey,version=2)=>svc.preparePlannedCheckoutDraft(actor,proposed.id,version,price.priceId,key,t.app.settings,t.app.offers,t.app.orders);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/checkout-draft',{version:2,priceId:price.priceId,requestKey:draftKey},owner.token)).status,404);
    await assert.rejects(draft(master));
    await assert.rejects(draft(driver));
    await assert.rejects(draft(other));
    await assert.rejects(draft(owner,'short'));
    await assert.rejects(draft()); // no currently published and accepted documents
    const admin=await t.login('+79990000001');
    const publish=async(audience:string,version:string)=>ok(await t.api('POST','/api/admin/offers',
      {audience,version,body:'Тестовая редакция условий для проверки внутреннего черновика оформления.'},admin.token));
    const docs:Record<string,string>={};
    for(const audience of ['client','performer','privacy']){
      const doc=await publish(audience,'planned-draft-1');docs[audience]=doc.id;
      if(audience!=='performer')ok(await t.api('POST','/api/offers/'+doc.id+'/accept',{},owner.token));
      if(audience!=='client')ok(await t.api('POST','/api/offers/'+doc.id+'/accept',{},master.token));
    }
    const [prepared,replay]=await Promise.all([draft(),draft()]);
    assert.deepEqual(replay,prepared);
    assert.equal(prepared.kind,'planned_checkout_draft');
    assert.match(prepared.fingerprint,/^[a-f0-9]{64}$/);
    for(const flag of ['financialConsent','bookingConfirmed','orderCreated','livePaymentReady','canCreateOrder'] as const)
      assert.equal(prepared[flag],false);
    assert.equal(Date.parse(prepared.expiresAt)-Date.parse(prepared.createdAt),600000);
    const saved=await t.db.one<{snapshot:any}>('select snapshot from planned_checkout_drafts where id=$1',[prepared.draftId]);
    assert.deepEqual(saved!.snapshot.documents,docs);
    assert.deepEqual(saved!.snapshot.proposal,price.proposal);
    assert.equal(saved!.snapshot.approvalReason,'всё через владельца');
    assert.equal(saved!.snapshot.createdBy,driver.id);
    assert.equal(saved!.snapshot.vehicleId,car);
    assert.equal(saved!.snapshot.financialConsent,false);
    await assert.rejects(t.db.query('update planned_checkout_drafts set expires_at=expires_at where id=$1',[prepared.draftId]),integrityError);
    await assert.rejects(draft(owner,draftKey,1));
    t.clock.advance(1);
    const newClient=await publish('client','planned-draft-2');
    await assert.rejects(draft());
    ok(await t.api('POST','/api/offers/'+newClient.id+'/accept',{},owner.token));
    await assert.rejects(draft()); // new effective terms invalidate exact replay
    const freshKey='planned_checkout_draft_002';
    const fresh=await draft(owner,freshKey);
    assert.notEqual(fresh.fingerprint,prepared.fingerprint);
    assert.notEqual(fresh.draftId,prepared.draftId);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from planned_checkout_drafts'))!.n,2);
    t.clock.advance(601);
    await assert.rejects(draft(owner,freshKey)); // expired draft cannot be reused
    assert.deepEqual(await counts(),baseline);
    assert.equal(await t.app.orders.hasUpcomingReservation(t.db,master.id),false);
    const cancel={version:2,reason:'Выезд больше не требуется'};
    const cancelled=ok(await t.api('POST',root+'/'+proposed.id+'/cancel',cancel,owner.token));
    assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.version,3);
    assert.equal((await t.api('GET',readScope,undefined,master.token)).status,409);
    assert.equal((await t.api('GET',readPrice,undefined,master.token)).status,409);
    assert.equal((await t.api('POST',estimatePath+'/acknowledge',ackBody,owner.token)).status,409);
    assert.deepEqual(ok(await t.api('POST',root+'/'+proposed.id+'/cancel',cancel,owner.token)),cancelled);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/cancel',cancel,master.token)).status,409);
    assert.equal((await t.api('POST',root+'/'+proposed.id+'/cancel',{...cancel,reason:'Другая причина'},owner.token)).status,409);
    const generic=await new ReservationAgreement(t.db,t.app.orders,t.clock.now).request(owner,master.id,time,'planned_neg_generic_001');
    assert.equal((await t.api('POST',root+'/'+generic.id+'/select',next,master.token)).status,404);
    assert.equal((await t.api('POST',root+'/'+generic.id+'/cancel',{...cancel,version:1},owner.token)).status,404);
    assert.equal(ok(await t.api('GET',root,undefined,master.token)).items.length,1);
    const second=ok(await t.api('POST',intents,{vehicleId:car,service:'electric',requestKey:'planned_neg_intent_002',...time},owner.token));
    ok(await t.api('POST',intents+'/'+second.id+'/decision',{version:second.version,allow:true},owner.token));
    const later=ok(await t.api('POST',root,{...body,intentId:second.id,requestKey:'planned_neg_request_002'},owner.token));
    ok(await t.api('POST',root+'/'+later.id+'/select',next,master.token));
    async function deadlineFor(token:string,reservationId:string){
      return ok(await t.api('GET',root,undefined,token)).items.find((x:any)=>x.id===reservationId);
    }
    assert.equal((await deadlineFor(owner.token,later.id)).deadline,null);
    t.clock.set(next.startsAt);
    for(const u of [owner,master]){
      const read=await deadlineFor(u.token,later.id);
      assert.equal(read.status,'selected');assert.equal(read.deadline,'elapsed');
      assert.equal(read.bookingConfirmed,false);assert.equal(read.orderCreated,false);
    }
    assert.equal(await deadlineFor(other.token,later.id),undefined);
    assert.equal((await deadlineFor(owner.token,proposed.id)).deadline,null);
    assert.equal((await t.app.plannedVisitMaintenance!.tick()).expiredProposals,1);
    for(const u of [owner,master]){
      const read=await deadlineFor(u.token,later.id);
      assert.equal(read.status,'cancelled');assert.equal(read.deadline,'expired');
    }
    assert.deepEqual(await counts(),baseline);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from performer_time_reservation_events where reservation_id=$1",[proposed.id]))!.n,7);

    // Complete app HTTP path: preserve the default app as the non-sandbox control.
    const windows={startsAt:iso(48),endsAt:iso(51)};
    const negotiate=async(suffix:string,windows:{startsAt:string;endsAt:string})=>{
      const third=ok(await t.api('POST',intents,{vehicleId:car,service:'electric',requestKey:'planned_neg_intent_'+suffix,...windows},driver.token));
      ok(await t.api('POST',intents+'/'+third.id+'/decision',{version:third.version,allow:true},owner.token));
      const r=ok(await t.api('POST',root,{...body,intentId:third.id,requestKey:'planned_neg_request_'+suffix},owner.token));
      const base=root+'/'+r.id, rev={version:2};
      ok(await t.api('POST',base+'/select',{version:1,...windows},master.token));
      const q=ok(await t.api('POST',base+'/estimate',{...rev,site},owner.token));
      ok(await t.api('POST',base+'/estimate/acknowledge',{...rev,quoteId:q.quoteId},owner.token));
      const sc=ok(await t.api('POST',base+'/scope',{...rev,quoteId:q.quoteId,description:share.description},owner.token));
      ok(await t.api('POST',base+'/scope/decision',{...rev,scopeId:sc.scopeId,accept:true},master.token));
      const pr=ok(await t.api('POST',base+'/price',{...rev,scopeId:sc.scopeId,callOut:price.proposal.amount.callOut,buffers:{prepMinutes:price.proposal.interval.prepMinutes,travelMinutes:price.proposal.interval.travelMinutes,afterMinutes:price.proposal.interval.afterMinutes}},master.token));
      ok(await t.api('POST',base+'/price/review',{...rev,priceId:pr.priceId},owner.token));
      return {r,base,rev,pr};
    };
    const {r,base,rev,pr}=await negotiate('003',windows);
    const laterWindow={startsAt:iso(55),endsAt:iso(57)};
    const laterBooking=await negotiate('004',laterWindow);
    assert.equal((await t.api('GET',base+'/sandbox-booking',undefined,owner.token)).status,404);
    assert.equal((await t.api('GET',root+'/sandbox-bookings?side=owner&page=1',undefined,owner.token)).status,404);
    assert.equal((await t.api('POST',base+'/sandbox-confirm',{...rev,draftId:r.id},owner.token)).status,404);
    assert.equal((await t.api('POST',base+'/sandbox-cancel',{orderId:r.id,reason:'Выезд не требуется'},owner.token)).status,404);
    config.sandboxInstance=true;
    const labApp=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now});
    let dropped=0;
    labServer=createServer((req,res)=>{
      const committedRoute=req.url===base+'/sandbox-confirm'||req.url===laterBooking.base+'/sandbox-cancel';
      if(req.headers['x-test-drop-response']==='1'&&req.method==='POST'&&committedRoute){
        // Discard only the successful response. app.handle reaches res.end
        // after the transaction resolves; errors must remain observable.
        const end=res.end.bind(res);
        res.end=((...args:any[])=>{
          if(res.statusCode===200){dropped++;return res.destroy();}
          return (end as (...args:any[])=>typeof res)(...args);
        }) as typeof res.end;
      }
      void labApp.handle(req,res);
    });
    await new Promise<void>(resolve=>labServer!.listen(0,'127.0.0.1',resolve));
    const host='http://127.0.0.1:'+(labServer.address() as AddressInfo).port;
    const labApi=async(method:string,path:string,token:string,payload?:unknown,drop=false,bookingPath=base)=>{
      const res=await fetch(host+bookingPath+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json',
        ...(drop?{'x-test-drop-response':'1'}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
      return {status:res.status,body:await res.json()};
    };
    const lab=async(path:string,payload:unknown)=>ok(await labApi('POST',path,owner.token,payload));
    const readBooking=(token=owner.token)=>labApi('GET','/sandbox-booking',token);
    assert.deepEqual(ok(await readBooking()),{kind:'sandbox_planned_booking_readback',reservationId:r.id,booking:null});
    assert.equal((await readBooking(other.token)).status,404);
    assert.equal((await readBooking(driver.token)).status,403);
    const open=await lab('/sandbox-checkout-draft',{...rev,priceId:pr.priceId,requestKey:'sandbox_checkout_003'});
    const confirm={...rev,draftId:open.draftId};
    await assert.rejects(svc.confirmPlannedSandbox(other,r.id,2,open.draftId,t.app.settings,t.app.offers,t.app.orders),{status:403});
    const oldDraft=await lab('/sandbox-checkout-draft',{...rev,priceId:pr.priceId,requestKey:'sandbox_checkout_004'});
    const occupied=await t.db.one<{id:string}>(`insert into performer_time_reservations
      (performer_id,client_id,starts_at,ends_at,status,decided_by,decision_at)
      values($1,$2,$3,$4,'confirmed',$2,$5) returning id`,[master.id,owner.id,pr.proposal.interval.startsAt,pr.proposal.interval.endsAt,t.clock.now()]);
    assert.equal((await labApi('POST','/sandbox-confirm',owner.token,confirm)).status,409);
    assert.deepEqual(await counts(),baseline);
    await t.db.query("update performer_time_reservations set status='cancelled',cancelled_at=$2,cancellation_reason='Тест: освободить время' where id=$1",[occupied!.id,t.clock.now()]);
    await assert.rejects(labApi('POST','/sandbox-confirm',owner.token,confirm,true),TypeError);
    assert.equal(dropped,1);
    // No second confirmation is needed to recover the committed original ID.
    const committed=ok(await readBooking());
    const [one,two]=await Promise.all([lab('/sandbox-confirm',confirm),lab('/sandbox-confirm',confirm)]);
    assert.deepEqual(one,two);
    assert.deepEqual(committed,{kind:'sandbox_planned_booking_readback',reservationId:r.id,
      booking:{orderId:one.orderId,status:'scheduled',...windows}});
    assert.deepEqual(ok(await readBooking(master.token)),committed);
    assert.equal((await readBooking(other.token)).status,404);
    const savedVisits=(side:string,token=owner.token,page='1')=>labApi('GET','?side='+side+'&page='+page,token,undefined,false,root+'/sandbox-bookings');
    const firstItem={reservationId:r.id,...committed.booking};
    assert.deepEqual(ok(await savedVisits('owner')),{kind:'sandbox_planned_bookings',page:1,hasMore:false,items:[firstItem]});
    assert.deepEqual(ok(await savedVisits('performer',master.token)).items,[firstItem]);
    assert.deepEqual(ok(await savedVisits('owner',other.token)).items,[]);
    assert.deepEqual(ok(await savedVisits('owner',master.token)).items,[]);
    assert.deepEqual(ok(await savedVisits('performer',owner.token)).items,[]);
    assert.equal((await savedVisits('owner',driver.token)).status,403);
    assert.equal((await savedVisits('owner',owner.token,'1&page=2')).status,400);
    assert.deepEqual(ok(await savedVisits('owner',owner.token,'2')).items,[]);
    assert.deepEqual(one,{kind:'sandbox_planned_booking',orderId:one.orderId,reservationId:r.id,version:3,
      ...windows,bookingConfirmed:true,orderCreated:true,sandbox:true,paymentCreated:false,dispatchStarted:false});
    assert.equal((await labApi('POST','/sandbox-confirm',owner.token,{...rev,draftId:oldDraft.draftId})).status,409);
    assert.deepEqual(await counts(),[baseline[0]+1,baseline[1],baseline[2]]);
    assert.equal(await t.app.orders.hasUpcomingReservation(t.db,master.id),true);
    assert.equal((await t.db.one<{status:string}>('select status from orders where id=$1',[one.orderId]))!.status,'scheduled');
    const from=windows.startsAt.slice(0,10),qs='?from='+from+'&to='+from;
    const find=async(route:string,token:string)=>{
      const result=await fetch(host+route+qs,{headers:{authorization:'Bearer '+token}});
      assert.equal(result.status,200);
      return (await result.json()).items.filter((x:any)=>x.order_id===one.orderId);
    };
    const [clientItem]=await find('/api/client/calendar',owner.token);
    const [masterItem]=await find('/api/performer/calendar',master.token);
    assert.deepEqual([clientItem.brand,clientItem.model],['DAF','XF']);
    assert.equal(clientItem.starts_at,windows.startsAt);
    assert.equal(clientItem.ends_at,windows.endsAt);
    assert.equal(masterItem.work_starts_at,windows.startsAt);
    assert.equal(masterItem.work_ends_at,windows.endsAt);
    assert.equal(masterItem.starts_at,pr.proposal.interval.startsAt);
    assert.equal(masterItem.ends_at,pr.proposal.interval.endsAt);
    assert.deepEqual(await find('/api/performer/calendar',other.token),[]);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from performer_time_reservation_events where reservation_id=$1 and event_type='planned_sandbox_confirmed'",[r.id]))!.n,1);
    const secondApi=(method:string,path:string,token=owner.token,payload?:unknown)=>
      labApi(method,path,token,payload,false,laterBooking.base);
    const draftToCancel=ok(await secondApi('POST','/sandbox-checkout-draft',owner.token,{
      ...laterBooking.rev,priceId:laterBooking.pr.priceId,requestKey:'sandbox_checkout_cancel_004'}));
    const orderToCancel=ok(await secondApi('POST','/sandbox-confirm',owner.token,{...laterBooking.rev,draftId:draftToCancel.draftId}));
    const cancelSandbox={orderId:orderToCancel.orderId,reason:'Учебный выезд больше не требуется'};
    assert.equal((await secondApi('POST','/sandbox-cancel',master.token,cancelSandbox)).status,403);
    assert.equal((await secondApi('POST','/sandbox-cancel',owner.token,{...cancelSandbox,orderId:one.orderId})).status,404);
    await assert.rejects(labApi('POST','/sandbox-cancel',owner.token,cancelSandbox,true,laterBooking.base),TypeError);
    assert.equal(dropped,2);
    // Recovery must return the original order as cancelled without another POST.
    const recoveredCancellation=ok(await secondApi('GET','/sandbox-booking')).booking;
    assert.deepEqual(recoveredCancellation,{orderId:orderToCancel.orderId,status:'cancelled',...laterWindow});
    const cancels=await Promise.all([secondApi('POST','/sandbox-cancel',owner.token,cancelSandbox),secondApi('POST','/sandbox-cancel',owner.token,cancelSandbox)]);
    assert.deepEqual(ok(cancels[0]),ok(cancels[1]));
    assert.equal((await secondApi('POST','/sandbox-cancel',owner.token,{...cancelSandbox,reason:'Другая причина'})).status,409);
    assert.deepEqual(ok(await secondApi('GET','/sandbox-booking')).booking,{orderId:orderToCancel.orderId,status:'cancelled',...laterWindow});
    assert.deepEqual(ok(await secondApi('GET','/sandbox-booking',master.token)),ok(await secondApi('GET','/sandbox-booking')));
    assert.equal((await readBooking(other.token)).status,404);
    assert.equal((await t.db.one<{status:string}>('select status from performer_time_reservations where id=$1',[r.id]))!.status,'confirmed');
    const freed=(await t.db.one<{status:string;cancelled_at:Date}>('select status,cancelled_at from performer_time_reservations where id=$1',[laterBooking.r.id]))!;
    assert.equal(freed.status,'cancelled');assert.equal(freed.cancelled_at.toISOString(),t.clock.now().toISOString());
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from order_events where order_id=$1 and type='planned_sandbox_cancelled'",[orderToCancel.orderId]))!.n,1);
    // The old interval can be reused; the other order still holds its own capacity.
    await t.db.query(`insert into performer_time_reservations
      (performer_id,client_id,starts_at,ends_at,status,decided_by,decision_at)
      values($1,$2,$3,$4,'confirmed',$2,$5)`,[master.id,owner.id,laterBooking.pr.proposal.interval.startsAt,laterBooking.pr.proposal.interval.endsAt,t.clock.now()]);
    assert.equal(t.app.plannedSandboxStart,null,'no activation worker outside sandbox');
    const due=pr.proposal.interval.startsAt;
    t.clock.set(new Date(Date.parse(due)-1).toISOString());
    assert.deepEqual(await labApp.plannedSandboxStart!.tick(),{started:0});
    assert.equal(ok(await readBooking()).booking.status,'scheduled');
    t.clock.set(due);
    await t.db.query("update client_prefs set pref='hide' where client_id=$1 and performer_id=$2",[owner.id,master.id]);
    assert.deepEqual(await labApp.plannedSandboxStart!.tick(),{started:0});
    assert.equal(ok(await readBooking()).booking.status,'scheduled');
    await t.db.query("update client_prefs set pref='fav' where client_id=$1 and performer_id=$2",[owner.id,master.id]);
    const labWorker=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now}).plannedSandboxStart!;
    const starts=await Promise.all([labApp.plannedSandboxStart!.tick(),labWorker.tick()]);
    assert.equal(starts.reduce((sum,result)=>sum+result.started,0),1,'two workers start the same booked order once');
    assert.deepEqual(await labApp.plannedSandboxStart!.tick(),{started:0});
    assert.deepEqual(ok(await readBooking()),{...committed,booking:{...committed.booking,status:'accepted'}});
    assert.deepEqual(ok(await readBooking(master.token)),ok(await readBooking()));
    const finalItems=[
      {reservationId:laterBooking.r.id,...recoveredCancellation},
      {...firstItem,status:'accepted'}
    ];
    assert.deepEqual(ok(await savedVisits('owner')).items,finalItems);
    assert.deepEqual(ok(await savedVisits('performer',master.token)).items,finalItems);
    assert.equal((await labApi('POST','/sandbox-cancel',owner.token,{...cancelSandbox,orderId:one.orderId})).status,409);
    assert.deepEqual(await counts(),[baseline[0]+2,baseline[1],baseline[2]]);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from order_events where order_id=$1 and type='planned_sandbox_started'",[one.orderId]))!.n,1);
  }finally{
    config.sandboxInstance=oldSandbox;
    if(labServer)await new Promise<void>(resolve=>labServer!.close(()=>resolve()));
    await t.close();
  }
});
