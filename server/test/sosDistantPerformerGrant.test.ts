import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setup} from './helpers.ts';
import {sha256} from '../src/util.ts';
import {Router} from '../src/http/router.ts';
import {SosDistantOfferStore} from '../src/services/sosDistantOfferStore.ts';
import {SosDistantPerformerGrant,projectDistantGrant,parseDistantBearer} from '../src/services/sosDistantPerformerGrant.ts';
import {registerDistantPerformerRoutes} from '../src/http/sosDistantPerformerRoutes.ts';
import type {DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';

test('performer route registration is explicitly enabled, exact bearer required',()=>{
  const router=new Router();
  registerDistantPerformerRoutes(router);
  for(const action of ['preview','confirm','withdraw'])assert.equal(router.match('POST','/api/performer/distant-offers/'+action),null);
  const token='a'.repeat(43);
  assert.equal(parseDistantBearer('Bearer '+token),token);
  for(const raw of [undefined,token,'Bearer x','Bearer '+token+' extra',['Bearer '+token]])
    assert.throws(()=>parseDistantBearer(raw),{status:401});
});

test('PG candidate: performer grant scope, atomic confirmation, withdrawal and revocation',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    await t.db.exec(await readFile(new URL('../../docs/sql/sos_distant_offer_candidate.sql',import.meta.url),'utf8'));
    const owner=await t.login('+79991112201','client');
    const worker=await t.login('+79991112202','master');
    const stranger=await t.login('+79991112203','master');
    const order=await t.db.one<{id:string}>(`insert into orders
      (client_id,created_by,service,is_sos,zone_id,tier,estimate,payment_method,status,location_region)
      values ($1,$1,'electric',true,'spb','eco','{}'::jsonb,'cash','no_performer','spb') returning id`,[owner.id]);
    assert.ok(order);
    const event=await t.db.one<{id:string}>(`insert into order_events(order_id,type,data)
      values ($1,'no_performer','{}'::jsonb) returning id::text as id`,[order.id]);
    assert.ok(event);
    const clock=await t.db.one<{now:Date}>('select clock_timestamp() as now');
    assert.ok(clock);
    const now=clock.now.getTime(),at=(ms:number)=>new Date(now+ms).toISOString();
    await t.db.query(`update sessions set expires_at=$2 where token_hash=$1`,[sha256(worker.token),at(3600000)]);
    await t.db.query(`update sessions set expires_at=$2 where token_hash=$1`,[sha256(stranger.token),at(3600000)]);
    const terms:DistantOfferTerms={offerId:randomUUID(),orderId:order.id,customerId:owner.id,
      performerId:worker.id,searchGeneration:event.id,revision:1,service:'electric',
      pricingSnapshotId:randomUUID(),callOutTotalKopecks:210000,currency:'RUB',
      offeredAt:at(-1000),expiresAt:at(300000),arrivalFrom:at(3600000),arrivalTo:at(7200000),roadEtaMinutes:null};
    const issue=async(v:DistantOfferTerms)=>t.db.query(`insert into sos_distant_performer_grants
      (offer_id,revision,order_id,performer_id,terms) values ($1,$2,$3,$4,$5::jsonb)`,
      [v.offerId,v.revision,v.orderId,v.performerId,JSON.stringify(v)]);
    const key={orderId:terms.orderId,offerId:terms.offerId,revision:1};
    const actor={id:worker.id,bearer:worker.token};
    let allowed=true,price=true;
    // Synthetic authority only for this transactional producer fixture.
    const store=new SosDistantOfferStore(t.db,{enabled:async()=>allowed,
      verifyProposal:async(q,v)=>({pricingSnapshotCurrent:price,performerEligible:!!await q.one(
        `select 1 from sos_distant_performer_consents c where offer_id=$1 and revision=$2
          and not exists(select 1 from sos_distant_performer_withdrawals w where w.offer_id=c.offer_id and w.revision=c.revision)
          and not exists(select 1 from sos_distant_performer_grants g where g.offer_id=c.offer_id and g.revision=c.revision and g.revoked_at is not null)`,
        [v.offerId,v.revision])})});
    const compensation={grossCallOutKopecks:200000,clientFeeKopecks:10000,customerTotalKopecks:210000,
      performerCommissionKopecks:10000,performerNetCallOutKopecks:190000};
    let quoteAvailable=true,changedEconomics=false;
    const service=new SosDistantPerformerGrant(t.db,store,async()=>allowed,async()=>quoteAvailable?
      (changedEconomics?{...compensation,performerCommissionKopecks:20000,performerNetCallOutKopecks:180000}:compensation):null);
    await assert.rejects(service.preview(actor,key),{status:409});
    await issue(terms);
    const preview=await service.preview(actor,key);
    assert.deepEqual(preview,projectDistantGrant(terms,compensation));
    assert.equal(Object.hasOwn(preview,'customerId'),false);
    assert.equal(Object.hasOwn(preview,'pricingSnapshotId'),false);
    await assert.rejects(service.preview({id:stranger.id,bearer:stranger.token},key),{status:409});
    await assert.rejects(service.preview({id:worker.id,bearer:stranger.token},key),{status:401});
    await assert.rejects(service.confirm(actor,{...key,digest:'0'.repeat(64),explicitlyConfirmed:true}),{status:409});
    const command={...key,digest:preview.digest,explicitlyConfirmed:true};
    quoteAvailable=false;
    await assert.rejects(service.preview(actor,key),{status:409});
    await assert.rejects(service.confirm(actor,command),{status:409});
    quoteAvailable=true;changedEconomics=true;
    await assert.rejects(service.confirm(actor,command),{status:409});
    changedEconomics=false;
    price=false;
    await assert.rejects(service.confirm(actor,command),{status:409});
    assert.equal((await t.db.query('select * from sos_distant_performer_consents')).length,0);
    price=true;
    const results=await Promise.all(Array.from({length:6},()=>service.confirm(actor,command)));
    assert.equal(results.filter(v=>!v.replayed).length,1);
    assert.equal((await t.db.query('select * from sos_distant_offer_versions')).length,1);
    assert.equal((await store.list(owner.id,order.id)).offers.length,1);
    allowed=false;
    assert.deepEqual(await service.withdraw(actor,key),{kind:'withdrawn',replayed:false});
    assert.deepEqual(await service.withdraw(actor,key),{kind:'withdrawn',replayed:true});
    allowed=true;
    await assert.rejects(service.confirm(actor,command),{status:409});
    assert.deepEqual((await store.list(owner.id,order.id)).offers,[]);
    const second={...terms,offerId:randomUUID()};
    await issue(second);
    const key2={...key,offerId:second.offerId};
    const p2=await service.preview(actor,key2);
    await service.confirm(actor,{...key2,digest:p2.digest,explicitlyConfirmed:true});
    // Fixture is single writer; production issuer must hold the order lock.
    await t.db.query('update sos_distant_performer_grants set revoked_at=clock_timestamp() where offer_id=$1',[second.offerId]);
    assert.deepEqual((await store.list(owner.id,order.id)).offers,[]);
    await assert.rejects(service.preview(actor,key2),{status:409});
    await t.db.query('delete from sessions where token_hash=$1',[sha256(worker.token)]);
    await assert.rejects(service.withdraw(actor,key2),{status:401});
    assert.deepEqual(await t.db.one('select status,performer_id from orders where id=$1',[order.id]),
      {status:'no_performer',performer_id:null});
  }finally{await t.close();}
});
