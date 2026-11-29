import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readOwnerOperationalSources} from '../src/services/ownerAttentionDisputes.ts';

test('explicit payment review appears without treating pending or abandoned creation as failures',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79991117771');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const empty=await readOwnerOperationalSources(t.db,actor);
    assert.equal(empty.sources.find(s=>s.source==='payment_reconciliation')?.coverage,'partial');
    assert.equal(empty.sources.find(s=>s.source==='payout_reconciliation')?.coverage,'partial');
    assert.deepEqual(empty.sources.find(s=>s.source==='payout_reconciliation')?.observed,{open:0,deferred:0,overdue:0});
    const ids:Record<string,string>={};
    for(const state of ['needs_review','prepared','sending','abandoned']){
      const order=(await t.db.one<{id:string}>(
        "insert into orders(client_id,created_by,service,zone_id,status) values ($1,$1,'electric','spb','searching') returning id",[customer.id]))!;
      const payment=(await t.db.one<{id:string}>(
        "insert into payments(order_id,kind,method,amount,client_fee,total,provider,idempotency_key) values ($1,'call_out','card',10000,500,10500,'mock',$2) returning id",
        [order.id,order.id+':fixture']))!;
      ids[state]=payment.id;
      await t.db.query("insert into payment_create_intents(payment_id,order_id,request) values($1,$2,$3::jsonb)",[payment.id,order.id,JSON.stringify({privatePayload:'fixture-secret'})]);
      await t.db.query("update payment_create_intents set status=$2 where payment_id=$1",[payment.id,state]);
    }
    const out=await readOwnerOperationalSources(t.db,actor);
    const items=out.items.filter(x=>x.source==='payment_reconciliation');
    assert.deepEqual(items.map(x=>x.id),['create_'+ids.needs_review]);
    assert.equal(items[0].dueAt,null);
    assert.equal(out.sources.find(s=>s.source==='payment_reconciliation')?.coverage,'partial');
    assert.equal(JSON.stringify(out).includes('fixture-secret'),false);
    assert.equal((await t.db.one<{status:string}>('select status from payment_create_intents where payment_id=$1',[ids.needs_review]))?.status,'needs_review');
  }finally{await t.close();}
});
