import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setup,ok} from './helpers.ts';
import {StoRepairRevisions} from '../src/services/stoRepairRevisions.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {CatalogQuoteSnapshot,QuoteRequest} from '../src/domain/stoCatalogQuote.ts';

const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
test('canonical catalog revision submit, exact replay, decision and legacy fences on disposable PG',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    await t.db.exec(await readFile(new URL('../../docs/sql/sto_catalog_quote_binding.sql',import.meta.url),'utf8'));
    const admin=await t.login('+79990000001');
    const station=await t.login('+79995556677','service');
    const client=await t.login('+79991112233');
    const outsider=await t.login('+79991112234');
    const center=ok(await t.api('PUT','/api/base',{name:'Учебная СТО',address:'Учебная улица 1',staff:{electric:'own'}},station.token)).center;
    ok(await t.api('POST','/api/admin/services/'+center.id+'/verify',{decision:'approved'},admin.token));
    const day=new Date(t.clock.now().getTime()+3*3600000).toISOString().slice(0,10);
    const booking=ok(await t.api('POST','/api/services/'+center.id+'/book',{need:'electric',day,arrival:'self'},client.token));
    await t.db.query("update service_bookings set status='diagnostics' where id=$1",[booking.id]);
    const user=(id:string,role:string):AuthUser=>({id,roles:[role],phone:'',name:null,status:'active',owner_id:null});
    const s=user(station.id,'service'),u=user(client.id,'client'),o=user(outsider.id,'client');
    let calls=0,price=10000;
    const provider=async():Promise<CatalogQuoteSnapshot>=>{
      calls++;
      return {centerId:center.id,revision:'r1',items:[{id:'work1',revision:'i1',name:'Диагностика',
        unit:'час',category:'work',grossUnitKopecks:price,tax:{kind:'not_applicable'},active:true}]};
    };
    const service=new StoRepairRevisions(t.db,provider),legacy=new StoRepairRevisions(t.db);
    const request:QuoteRequest={centerId:center.id,bookingId:booking.id,version:1,catalogRevision:'r1',
      lines:[{itemId:'work1',itemRevision:'i1',quantityMilli:1000}]};
    await assert.rejects(legacy.submitCatalog(s,hash(station.token),request,'catalog-request-001'),{status:409});
    await assert.rejects(service.submitCatalog(s,hash(client.token),request,'catalog-request-001'),{status:403});
    assert.equal(calls,0);
    const first=await service.submitCatalog(s,hash(station.token),request,'catalog-request-001');
    assert.equal(first.revision.totals.total,10000);
    price=20000;
    assert.deepEqual(await service.submitCatalog(s,hash(station.token),request,'catalog-request-001'),first);
    assert.equal(calls,1);
    await assert.rejects(service.submitCatalog(s,hash(station.token),{...request,lines:[{...request.lines[0],quantityMilli:2000}]},'catalog-request-001'),{status:409});
    await assert.rejects(service.submit(s,booking.id,1,first.revision.amounts,'legacy-request-001'),{status:409});
    await assert.rejects(legacy.submit(s,booking.id,1,first.revision.amounts,'legacy-request-002')); // database fence
    const current=await service.currentCatalog(u,hash(client.token),booking.id,'customer');
    assert.equal(current.binding?.kind,'catalog');
    if(current.binding?.kind==='catalog')assert.equal(current.binding.quote.lines[0].grossUnitKopecks,10000);
    await assert.rejects(service.currentCatalog(o,hash(outsider.token),booking.id,'customer'),{status:403});
    const decision={centerId:center.id,bookingId:booking.id,version:1,fingerprint:first.fingerprint,decision:'accepted' as const};
    await assert.rejects(service.decideCatalog(u,hash(client.token),{...decision,fingerprint:'0'.repeat(64)}),{status:409});
    await assert.rejects(service.decide(u,booking.id,1,'accepted'),{status:409});
    await assert.rejects(legacy.decide(u,booking.id,1,'accepted')); // inactive candidate trigger, applied only here
    const accepted=await service.decideCatalog(u,hash(client.token),decision);
    assert.equal(accepted.revision.status,'accepted');
    assert.deepEqual(await service.decideCatalog(u,hash(client.token),decision),accepted);
    await assert.rejects(service.decideCatalog(u,hash(client.token),{...decision,decision:'rejected'}),{status:409});
    await t.db.query("update service_bookings set status='ready',ready_at=now(),works=array['Диагностика']::text[] where id=$1",[booking.id]);
    await assert.rejects(service.reportFinal(s,booking.id,1,1),{status:409});
    await assert.rejects(legacy.reportFinal(s,booking.id,1,1));
    await t.db.query('delete from sessions where token_hash=$1',[hash(client.token)]);
    await assert.rejects(service.decideCatalog(u,hash(client.token),decision),{status:403});
    const count=await t.db.one<{n:number}>('select count(*)::int as n from sto_repair_revision_decisions where booking_id=$1',[booking.id]);
    assert.equal(count?.n,1);
    assert.equal((await t.db.one<{amount:number|null}>('select amount from service_bookings where id=$1',[booking.id]))?.amount,null);
  }finally{await t.close();}
});
