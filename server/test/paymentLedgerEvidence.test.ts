import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {readPaymentLedgerEvidence} from '../src/services/paymentLedgerEvidence.ts';

test('payment evidence uses explicit ledger links and never infers bank settlement', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996663901');
    const order=ok(await t.api('POST','/api/orders',{service:'consult'},owner.token)).order;
    const payment=await t.db.one<{id:string}>(`insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,provider_payment_id,idempotency_key)
      values($1,'consult','invoice',10000,500,10500,'captured','manual','test-reference','test-ledger-evidence-1') returning id`,[order.id]);
    assert.ok(payment);
    const read=()=>readPaymentLedgerEvidence(t.db,payment.id);
    const put=async(account:string,kind:string,amount:number,linked=true)=>{
      await t.db.query('insert into ledger_entries(order_id,payment_id,account,kind,amount) values($1,$2,$3,$4,$5)',
        [order.id,linked?payment.id:null,account,kind,amount]);
    };
    assert.equal((await read()).reason,'payment_postings_missing');
    await put('client','payment',-10500,false);
    await put('platform','fee',10500,false);
    assert.equal((await read()).reason,'order_level_postings_not_allocated');
    await put('client','payment',-10500);
    await put('performer','earning',9500);
    await put('platform','fee',1000);
    const evidence=await read();
    assert.equal(evidence.status,'internally_linked');
    assert.equal(evidence.grossRecordedMinor,'10500');
    assert.equal(evidence.linkedBalanceMinor,'0');
    assert.equal(evidence.bankOutcomeConfirmed,false);
    assert.equal(evidence.bankNetExpectedMinor,null);
    await put('platform','fee',1);
    assert.equal((await read()).status,'inconsistent');
    await put('platform','fee',-1);
    await put('client','payment',-10500);
    await put('platform','fee',10500);
    assert.equal((await read()).status,'inconsistent','balanced duplicate debit is still inconsistent');
    await t.db.query("update payments set status='partially_refunded',refunded_amount=1 where id=$1",[payment.id]);
    assert.equal((await read()).reason,'capture_or_refund_not_covered');
  }finally{await t.close();}
});
