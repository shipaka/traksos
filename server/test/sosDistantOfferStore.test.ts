import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setup} from './helpers.ts';
import {SosDistantOfferStore} from '../src/services/sosDistantOfferStore.ts';
import type {DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';

const decision=(terms:DistantOfferTerms,value:'accept'|'decline'='accept')=>
  ({terms,decision:value,explicitlyConfirmed:true});
const unavailable=(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===409;

test('candidate PostgreSQL schema: exact revisions, serialized competing acceptances and owner fences',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    await t.db.exec(await readFile(new URL('../../docs/sql/sos_distant_offer_candidate.sql',import.meta.url),'utf8'));
    const owner=await t.login('+79991112101','client');
    const outsider=await t.login('+79991112102','client');
    const performer=await t.login('+79991112103','master');
    const order=await t.db.one<{id:string}>(`insert into orders
      (client_id,created_by,service,is_sos,zone_id,tier,estimate,payment_method,status,location_region)
      values ($1,$1,'electric',true,'spb','eco','{}'::jsonb,'cash','no_performer','spb') returning id`,[owner.id]);
    assert.ok(order);
    const event=await t.db.one<{id:string}>(`insert into order_events(order_id,type,data)
      values ($1,'no_performer','{}'::jsonb) returning id::text as id`,[order.id]);
    assert.ok(event);
    const clock=await t.db.one<{now:Date}>('select clock_timestamp() as now');
    assert.ok(clock);
    const base=clock.now.getTime();
    const at=(delta:number)=>new Date(base+delta).toISOString();
    const terms:DistantOfferTerms={offerId:randomUUID(),orderId:order.id,customerId:owner.id,
      performerId:performer.id,searchGeneration:event.id,revision:1,service:'electric',
      pricingSnapshotId:randomUUID(),callOutTotalKopecks:450000,currency:'RUB',
      offeredAt:at(-1000),expiresAt:at(300000),arrivalFrom:at(3600000),arrivalTo:at(7200000),
      roadEtaMinutes:null};
    let enabled=true,eligible=true,price=true;
    // Synthetic gate only: this is a store concurrency test, not proof of
    // canonical performer consent, availability or financial integration.
    const store=new SosDistantOfferStore(t.db,{enabled:async()=>enabled,
      verifyProposal:async()=>({performerEligible:eligible,pricingSnapshotCurrent:price})});
    assert.equal((await store.publish(terms)).replayed,false);
    assert.equal((await store.publish(terms)).replayed,true);
    await assert.rejects(store.publish({...terms,revision:3}),unavailable);
    const next={...terms,revision:2,callOutTotalKopecks:460000,pricingSnapshotId:randomUUID()};
    await store.publish(next);
    assert.deepEqual((await store.list(owner.id,order.id)).offers,[next]);
    await assert.rejects(store.list(outsider.id,order.id),{status:403});
    await assert.rejects(store.decide(owner.id,order.id,decision(terms)),unavailable);
    await assert.rejects(store.decide(outsider.id,order.id,decision(next)),{status:403});
    price=false;
    await assert.rejects(store.decide(owner.id,order.id,decision(next)),unavailable);
    assert.deepEqual((await store.list(owner.id,order.id)).offers,[]);
    price=true;
    eligible=false;
    await assert.rejects(store.decide(owner.id,order.id,decision(next)),unavailable);
    eligible=true;
    enabled=false;
    await assert.rejects(store.list(owner.id,order.id),unavailable);
    enabled=true;

    const declined={...terms,offerId:randomUUID()};
    await store.publish(declined);
    assert.equal((await store.decide(owner.id,order.id,decision(declined,'decline'))).kind,'declined_intent');
    assert.equal((await store.decide(owner.id,order.id,decision(declined,'decline'))).replayed,true);
    await assert.rejects(store.decide(owner.id,order.id,decision(declined)),unavailable);
    const another={...terms,offerId:randomUUID()};
    await store.publish(another);
    const competing=await Promise.allSettled([next,another].map(v=>store.decide(owner.id,order.id,decision(v))));
    assert.equal(competing.filter(v=>v.status==='fulfilled').length,1);
    const winner=competing[0].status==='fulfilled'?next:another;
    const duplicate=await Promise.all(Array.from({length:12},()=>store.decide(owner.id,order.id,decision(winner))));
    assert.ok(duplicate.every(v=>v.kind==='accepted_intent'&&v.replayed));
    assert.equal((await t.db.query("select * from sos_distant_offer_decisions where decision='accept'")).length,1);
    assert.deepEqual(await store.list(owner.id,order.id),{offers:[],acceptedIntent:true});
    const unchanged=await t.db.one('select status,performer_id from orders where id=$1',[order.id]);
    assert.deepEqual(unchanged,{status:'no_performer',performer_id:null});
    await t.db.query("update orders set status='cancelled' where id=$1",[order.id]);
    await assert.rejects(store.decide(owner.id,order.id,decision(winner)),unavailable);
  }finally{await t.close();}
});
