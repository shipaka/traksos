import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {observePaymentLedgerException} from '../src/services/paymentLedgerExceptions.ts';

test('repeat and concurrent mismatches retain one case and distinct evidence without closing it', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const user=await t.login('+79996663921');
    const order=ok(await t.api('POST','/api/orders',{service:'consult'},user.token)).order;
    const p=await t.db.one<{id:string}>(`insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key)
      values($1,'consult','invoice',10000,500,10500,'captured','manual','test-exception-1') returning id`,[order.id]);
    assert.ok(p);
    const observe=()=>observePaymentLedgerException(t.db,p.id);
    const add=async(account:string,kind:string,amount:number)=>t.db.query(
      'insert into ledger_entries(order_id,payment_id,account,kind,amount) values($1,$2,$3,$4,$5)',
      [order.id,p.id,account,kind,amount]);
    const counts=async()=>t.db.one<{cases:number;evidence:number}>(`select
      (select count(*)::int from payment_ledger_exception_cases where payment_id=$1) as cases,
      (select count(*)::int from payment_ledger_exception_evidence where payment_id=$1) as evidence`,[p.id]);
    assert.deepEqual(await observe(),{observation:'unknown',caseRecorded:false});
    assert.deepEqual(await counts(),{cases:0,evidence:0});
    await add('client','payment',-10500);
    await add('performer','earning',9500);
    await add('platform','fee',1001);
    assert.deepEqual(await Promise.all([observe(),observe()]),[
      {observation:'inconsistent',caseRecorded:true},{observation:'inconsistent',caseRecorded:true}]);
    assert.deepEqual(await counts(),{cases:1,evidence:1});
    await add('platform','fee',1);
    await observe();
    assert.deepEqual(await counts(),{cases:1,evidence:2});
    const evidence=await t.db.query<{balance:string}>(`select linked_balance_minor as balance
      from payment_ledger_exception_evidence where payment_id=$1 order by id`,[p.id]);
    assert.deepEqual(evidence.map(e=>e.balance),['1','2']);
    await add('platform','fee',-2);
    assert.deepEqual(await observe(),{observation:'internally_linked',caseRecorded:false});
    await t.db.query("update payments set status='partially_refunded',refunded_amount=1 where id=$1",[p.id]);
    assert.deepEqual(await observe(),{observation:'unknown',caseRecorded:false});
    assert.deepEqual(await counts(),{cases:1,evidence:2},'neither a clean nor unknown observation erases an existing case');
  }finally{await t.close();}
});
