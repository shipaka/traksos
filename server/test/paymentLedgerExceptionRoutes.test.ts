import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {observePaymentLedgerException} from '../src/services/paymentLedgerExceptions.ts';

test('admin financial exception routes expose internal evidence only, with strict auth and query validation', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996663941');
    const admin=await t.login('+79990000001');
    const order=ok(await t.api('POST','/api/orders',{service:'consult'},owner.token)).order;
    const payment=await t.db.one<{id:string}>(`insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,provider_payment_id,idempotency_key)
      values($1,'consult','invoice',10000,500,10500,'captured','manual','private-bank-ref','exception-route-fixture') returning id`,[order.id]);
    assert.ok(payment);
    await t.db.query(`insert into ledger_entries(order_id,payment_id,account,kind,amount)
      values($1,$2,'client','payment',-10500),($1,$2,'performer','earning',9500),($1,$2,'platform','fee',1001)`,[order.id,payment.id]);
    await observePaymentLedgerException(t.db,payment.id);
    const path='/api/admin/payment-ledger-exceptions';
    const get=(suffix:string,token?:string)=>t.api('GET',path+suffix,undefined,token);
    assert.equal((await get('')).status,401);
    assert.equal((await get('',owner.token)).status,403);
    assert.equal((await get('/'+payment.id,owner.token)).status,403);
    const list=ok(await get('?limit=1',admin.token));
    assert.equal(list.items[0].paymentId,payment.id);
    assert.equal(list.bankOutcomeConfirmed,false);
    const detail=ok(await get('/'+payment.id,admin.token));
    assert.equal(detail.evidence[0].linkedBalanceMinor,'1');
    assert.equal(detail.automaticResolution,false);
    assert.ok(!JSON.stringify(detail).includes('private-bank-ref'));
    for(const query of ['?limit=0','?limit=201','?limit=1&limit=2','?ownerId='+owner.id,'?limit=','/bad']){
      assert.equal((await get(query,admin.token)).status,400,query);
    }
    assert.equal((await get('/00000000-0000-0000-0000-000000000000',admin.token)).status,404);
    const raw=await fetch(t.base+path,{headers:{authorization:'Bearer '+admin.token}});
    assert.equal(raw.headers.get('cache-control'),'no-store');
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[admin.id]);
    assert.equal((await get('',admin.token)).status,403);
  }finally{await t.close();}
});
