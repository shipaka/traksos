import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { defaultSettings } from '../src/domain/defaults.ts';
import { ConsultSpecialtyQuoteStore, type ConsultQuotePolicy, type InsertConsultOrder } from '../src/services/consultSpecialtyQuoteStore.ts';
import type { ConsultConsent } from '../src/domain/consultSpecialtyQuote.ts';

const scope = { clientId:'00000000-0000-4000-8000-000000000001', actorId:'00000000-0000-4000-8000-000000000002', vehicleId:null };
function fixture() {
  let quote: any = null, order: any = null, allowed = true, price = 90_000, now = 1000;
  let orderWrites = 0, rejectLink = false, rejectOrder = false;
  const q = {
    async one(sql: string, p: any[] = []) {
      if (sql.includes('clock_timestamp()')) return { ms:String(now) };
      if (sql.startsWith('insert into consult_specialty_quotes')) {
        quote = {id:p[0],client_id:p[1],actor_id:p[2],vehicle_id:p[3],specialty:p[4],tariff_revision:p[5],total:p[6],issued_ms:String(p[7]),expires_ms:String(p[8]),order_id:null};
        return {id:p[0]};
      }
      if (sql.startsWith('select * from consult_specialty_quotes'))
        return quote && quote.id===p[0] && quote.client_id===p[1] && quote.actor_id===p[2] && quote.vehicle_id===p[3] ? {...quote}:null;
      if (sql.startsWith('select id from orders'))
        return !rejectOrder && order?.id===p[0] && order.total===p[4] ? {id:p[0]}:null;
      if (sql.startsWith('update consult_specialty_quotes')) {
        if (rejectLink || !quote || quote.id!==p[0] || quote.order_id!==null) return null;
        quote.order_id=p[1]; return {id:p[0]};
      }
      throw new Error('unexpected SQL');
    },
    async query() { throw new Error('unexpected SQL'); },
  } as unknown as Queryable;
  const db = {driver:'pg', async tx<T>(fn:(q:Queryable)=>Promise<T>) {
    const prevQuote=structuredClone(quote), prevOrder=structuredClone(order);
    try { return await fn(q); } catch(e) { quote=prevQuote; order=prevOrder; throw e; }
  }} as Db;
  const policy:ConsultQuotePolicy=async()=>allowed ? {pricing:defaultSettings.pricing,tariff:{enabled:true,revision:'r1',specialties:{electric:price}}}:null;
  const store=new ConsultSpecialtyQuoteStore(db,policy,true);
  const insert:InsertConsultOrder=async (tx,id,original)=>{
    assert.equal(tx,q); orderWrites++; order={id,total:original.total};
  };
  return {db,policy,store,insert, get writes(){return orderWrites;},get order(){return order;},
    deny:()=>{allowed=false;},changePrice:()=>{price=95_000;},setNow:(v:number)=>{now=v;},
    failLink:()=>{rejectLink=true;},failOrder:()=>{rejectOrder=true;}};
}
async function issued(f:ReturnType<typeof fixture>) {
  const quote=await f.store.issue(scope,'electric',2000);
  assert.ok(quote);
  const consent:ConsultConsent={quoteId:quote.id,specialty:quote.specialty,tariffRevision:quote.tariffRevision,total:quote.total,accepted:true};
  return consent;
}
test('default-off and non-PG stores issue nothing',async()=>{
  const f=fixture();
  assert.equal(await new ConsultSpecialtyQuoteStore(f.db,f.policy).issue(scope,'electric',2000),null);
  const mini={...f.db,driver:'mini' as const};
  assert.equal(await new ConsultSpecialtyQuoteStore(mini,f.policy,true).issue(scope,'electric',2000),null);
});
test('server issues distinct IDs and bounds TTL',async()=>{
  const f=fixture();
  const first=await issued(f), second=await issued(f);
  assert.notEqual(first.quoteId,second.quoteId);
  assert.equal(await f.store.issue(scope,'electric',300001),null);
  assert.equal(await f.store.issue(scope,'constructor',2000),null);
});
test('exact quote consumed once, no automatic resend',async()=>{
  const f=fixture(), consent=await issued(f);
  const result=await f.store.consume(scope,consent,f.insert);
  assert.equal(result.status,'created');
  assert.deepEqual(await f.store.consume(scope,consent,f.insert),{status:'already_used'});
  assert.deepEqual(await f.store.consume(scope,{...consent,total:1},f.insert),{status:'requote'});
  assert.equal(f.writes,1);
});
test('foreign scope or revoked authority cannot create or disclose order',async()=>{
  const f=fixture(), consent=await issued(f);
  assert.deepEqual(await f.store.consume({...scope,actorId:scope.clientId},consent,f.insert),{status:'requote'});
  f.deny();
  assert.deepEqual(await f.store.consume(scope,consent,f.insert),{status:'requote'});
  assert.equal(f.writes,0);
});
test('price change or expiry rejects before insert',async()=>{
  const f=fixture(), consent=await issued(f);
  f.setNow(3000);
  assert.deepEqual(await f.store.consume(scope,consent,f.insert),{status:'requote'});
  f.setNow(1500); f.changePrice();
  assert.deepEqual(await f.store.consume(scope,consent,f.insert),{status:'requote'});
  assert.equal(f.writes,0);
});
test('expiry after insert throws to rollback the transaction',async()=>{
  const f=fixture(), consent=await issued(f);
  await assert.rejects(f.store.consume(scope,consent,async(q,id,quote)=>{
    await f.insert(q,id,quote); f.setNow(3000);
  }),/consult_quote_expired_during_insert/);
  assert.equal(f.order,null);
});
test('persisted order mismatch or failed link causes rollback',async()=>{
  for(const fail of ['failOrder','failLink'] as const){
    const f=fixture(), consent=await issued(f);
    f[fail]();
    await assert.rejects(f.store.consume(scope,consent,f.insert),/consult_quote_(order_mismatch|consume_failed)/);
    assert.equal(f.order,null);
  }
});

test('authority or approved price changes after insert cause rollback',async()=>{
  for(const change of ['deny','changePrice'] as const) {
    const f=fixture(), consent=await issued(f);
    await assert.rejects(f.store.consume(scope,consent,async(q,id,quote)=>{
      await f.insert(q,id,quote); f[change]();
    }),/consult_quote_authority_changed_during_insert/);
    assert.equal(f.order,null);
  }
});
