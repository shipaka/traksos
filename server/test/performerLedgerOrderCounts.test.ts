import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { performerLedgerComparison, performerLedgerPeriod } from '../src/services/performerLedgerPeriod.ts';

test('completed orders and historic recorded settlements use separate dates and trusted source links', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const customer=await t.login('+79996663451');
    const actor=await t.login('+79996663452','master');
    const foreign=await t.login('+79996663453','master');
    const admin=await t.login('+79990000001');
    const prev='2026-11-28T20:59:59Z', first='2026-11-28T21:00:00Z', next='2026-11-29T21:00:00Z';
    // Synthetic rows for historical accounting only; no provider calls.
    const order=async(method:string,at:string,owner=actor.id,status='completed')=>
      (await t.db.one<{id:string}>(`insert into orders(client_id,created_by,performer_id,service,payment_method,status,completed_at)
        values ($1,$1,$2,'consult',$3,$4,$5) returning id`,[customer.id,owner,method,status,at]))!.id;
    const earning=(id:string,owner=actor.id,payment:string|null=null)=>t.db.query(
      "insert into ledger_entries(account,performer_id,order_id,payment_id,kind,amount,created_at) values ('performer',$1,$2,$3,'earning',100,$4)",[owner,id,payment,first]);
    const paid=(id:string,at:string,by:string|null=null)=>t.db.query(
      "insert into order_events(order_id,actor_id,type,created_at) values ($1,$2,'paid',$3)",[id,by,at]);
    const online=await order('online',prev);
    await earning(online);await paid(online,first);await paid(online,next);
    const delayed=await order('online',first);
    await earning(delayed);await paid(delayed,next);
    const missing=await order('online',first);
    await paid(missing,first); // no own earning evidence
    const unsupported=await order('online',first);
    await earning(unsupported);await paid(unsupported,first,customer.id); // not the system event
    await order('cash',first);
    const invoice=await order('invoice',first);
    const payment=(await t.db.one<{id:string}>(`insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key)
      values ($1,'work','invoice',100,5,105,'captured','invoice',$2) returning id`,[invoice,invoice+':invoice']))!.id;
    await earning(invoice,actor.id,payment);
    await t.db.query("insert into audit_log(actor_id,action,target,created_at) values ($1,'invoice.paid',$2,$3),($1,'invoice.paid',$2,$4)",[admin.id,payment,first,next]);
    const unrelated=await order('online',first,foreign.id);
    await earning(unrelated,foreign.id);await paid(unrelated,first);
    const cancelled=await order('online',first,actor.id,'cancelled');
    await earning(cancelled);await paid(cancelled,first);
    const day={fromDate:'2026-11-29',untilDate:'2026-11-30'}, later={fromDate:'2026-11-30',untilDate:'2026-12-01'};
    const result=await performerLedgerComparison(t.db,actor.id,day,later);
    assert.deepEqual(result.current.orderActivity,{completedOrders:'5',completedCashOrders:'1',
      recordedOnlineSettlements:'1',recordedInvoiceSettlements:'1',recordedSettledOrders:'2',coverage:'partial'});
    assert.deepEqual(result.reference.orderActivity,{completedOrders:'0',completedCashOrders:'0',
      recordedOnlineSettlements:'1',recordedInvoiceSettlements:'0',recordedSettledOrders:'1',coverage:'partial'});
    assert.equal(result.current.bankReceiptConfirmed,false);
    const other=await performerLedgerPeriod(t.db,foreign.id,day.fromDate,day.untilDate);
    assert.equal(other.orderActivity.completedOrders,'1');
    assert.equal(other.orderActivity.recordedSettledOrders,'1');
    await t.db.query("update payments set status='refunded' where id=$1",[payment]);
    assert.equal((await performerLedgerPeriod(t.db,actor.id,day.fromDate,day.untilDate)).orderActivity.recordedInvoiceSettlements,'1',
      'historic recorded settlement remains distinct from current refunded status');
  } finally { await t.close(); }
});
