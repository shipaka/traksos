import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import { defaultSettings } from '../src/domain/defaults.ts';
import type { ConsultQuote } from '../src/domain/consultSpecialtyQuote.ts';
import type { ConsultQuotePolicy } from '../src/services/consultSpecialtyQuoteStore.ts';
import { guardedConsultOrderInsert, type ConsultOrderTerms, type CanonicalConsultInsert, type SharedFleetSpendFence } from '../src/services/consultSpecialtyOrderGate.ts';

const quote:ConsultQuote={
  id:'00000000-0000-4000-8000-000000000001',
  scope:{clientId:'00000000-0000-4000-8000-000000000002',actorId:'00000000-0000-4000-8000-000000000003',vehicleId:'00000000-0000-4000-8000-000000000004'},
  specialty:'electric',tariffRevision:'approved-r1',total:95000,issuedAt:1000,expiresAt:2000,
};
const orderId='00000000-0000-4000-8000-000000000005';
function fixture(){
  let fleet:unknown={}, spent:unknown='0', exact=true, enabled=true, price=quote.total, fenced=true;
  let writes=0, fences=0, terms:ConsultOrderTerms|undefined;
  const calls:{sql:string;p:unknown[]}[]=[];
  const q={
    async one(sql:string,p:unknown[]=[]){
      calls.push({sql,p});
      if(sql.includes('select fleet from users'))return {fleet};
      if(sql.includes('sum('))return {s:spent};
      if(sql.includes('select id from orders')){
        assert.equal(p[0],orderId);assert.deepEqual(JSON.parse(p[4] as string),terms?.estimate);
        assert.equal(p[5],terms?.status);assert.equal(p[6],terms?.ownerNote);
        return exact?{id:orderId}:null;
      }
      throw new Error('unexpected query');
    }
  } as unknown as Queryable;
  const policy:ConsultQuotePolicy=async()=>({pricing:defaultSettings.pricing,tariff:{enabled,revision:quote.tariffRevision,specialties:{electric:price}}});
  const fence:SharedFleetSpendFence=async(tx,scope)=>{assert.equal(tx,q);assert.equal(scope.actorId,quote.scope.actorId);fences++;return fenced;};
  const writer:CanonicalConsultInsert=async(tx,id,original,t)=>{
    assert.equal(tx,q);assert.equal(id,orderId);assert.equal(original.id,quote.id);
    terms=structuredClone(t);writes++;
  };
  return {q,calls,policy,fence,writer,run:(v=quote)=>guardedConsultOrderInsert(policy,fence,writer)(q,orderId,v),
    get writes(){return writes;},get fences(){return fences;},get terms(){return terms;},
    setFleet:(v:unknown)=>{fleet=v;},setSpent:(v:unknown)=>{spent=v;},mismatch:()=>{exact=false;},
    disable:()=>{enabled=false;},changePrice:()=>{price++;},noFence:()=>{fenced=false;}};
}
test('owner quotation uses exact fixed consultation estimate with no additional fee',async()=>{
  const f=fixture();await f.run({...quote,scope:{...quote.scope,actorId:quote.scope.clientId,vehicleId:null}});
  assert.equal(f.writes,1);assert.equal(f.fences,0);
  assert.equal(f.terms?.status,'searching');assert.equal(f.terms?.ownerNote,null);
  assert.equal(f.terms?.estimate.callOut,quote.total);assert.equal(f.terms?.estimate.hour,null);
  assert.equal(f.terms?.estimate.km,0);assert.equal(f.terms?.estimate.night,false);
  assert.equal(f.terms?.estimate.consultSpecialty,quote.specialty);
  assert.equal(f.terms?.estimate.consultQuoteId,quote.id);assert.equal(f.terms?.clientFeePct,0);
  assert.ok(!f.calls.some(c=>c.sql.includes('select fleet')));
});
test('driver requires owner decision in approve mode or above per-order limit',async()=>{
  for(const settings of [{mode:'approve'},{mode:'limit',perOrder:94999}]){
    const f=fixture();f.setFleet(settings);await f.run();
    assert.equal(f.terms?.status,'awaiting_owner');assert.ok(f.terms?.ownerNote);assert.equal(f.fences,0);
  }
  const f=fixture();f.setFleet({perOrder:95000});await f.run();assert.equal(f.terms?.status,'searching');
});
test('explicit prohibition and invalid limits fail closed before insert',async()=>{
  for(const settings of [{allow:{consult:false}},{allow:{consult:'true'}},{perMonth:-1},{perOrder:1.5},{mode:'unknown'}]){
    const f=fixture();f.setFleet(settings);await assert.rejects(f.run(),/consult_fleet_/);assert.equal(f.writes,0);
  }
});
test('monthly budget requires shared canonical fence and Moscow month total',async()=>{
  const f=fixture();f.setFleet({perMonth:100000});f.noFence();
  await assert.rejects(f.run(),/consult_shared_spend_fence_missing/);assert.equal(f.writes,0);
  const g=fixture();g.setFleet({perMonth:100000});g.setSpent('5000');await g.run();
  assert.equal(g.fences,1);assert.equal(g.terms?.status,'searching');
  const sql=g.calls.find(c=>c.sql.includes('sum('));
  assert.ok(sql?.sql.includes('Europe/Moscow'));assert.ok(sql?.sql.includes("'awaiting_owner'"));
  assert.deepEqual(sql?.p,[quote.scope.actorId]);
});
test('monthly overspend, including large integer totals, requires approval',async()=>{
  for(const spent of ['5001','90071992547409930000']){
    const f=fixture();f.setFleet({perMonth:100000});f.setSpent(spent);await f.run();
    assert.equal(f.terms?.status,'awaiting_owner');
  }
});
test('unknown monthly total and changed or disabled tariff cannot create order',async()=>{
  const f=fixture();f.setFleet({perMonth:100000});f.setSpent(null);
  await assert.rejects(f.run(),/consult_fleet_spend_unknown/);assert.equal(f.writes,0);
  for(const action of ['disable','changePrice'] as const){
    const g=fixture();g[action]();await assert.rejects(g.run(),/consult_order_tariff_changed/);assert.equal(g.writes,0);
  }
});
test('writer must persist exact quote, owner status and no payment or dispatch',async()=>{
  const f=fixture();f.mismatch();await assert.rejects(f.run(),/consult_order_terms_mismatch/);
  const sql=f.calls.at(-1)?.sql??'';
  assert.ok(sql.includes('estimate=$5::jsonb'));assert.ok(sql.includes('is_sos=false'));
  assert.ok(sql.includes('dispatch_started_at is null'));assert.ok(sql.includes('not exists(select 1 from payments'));
});
