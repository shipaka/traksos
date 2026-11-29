import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {recordPerformerExpense,performerExpensePeriod} from '../src/services/performerExpenses.ts';

test('personal actual expense register is isolated, idempotent and never turns absence into zero costs', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const a=await t.login('+79996663461','master');
    const b=await t.login('+79996663462','master');
    const customer=await t.login('+79996663463');
    const dates=(await t.db.one<{today:string;tomorrow:string;yesterday:string}>(`select
      (now() at time zone 'Europe/Moscow')::date::text as today,
      ((now() at time zone 'Europe/Moscow')::date+1)::text as tomorrow,
      ((now() at time zone 'Europe/Moscow')::date-1)::text as yesterday`))!;
    const order=async(performer:string)=>(await t.db.one<{id:string}>(`insert into orders(client_id,created_by,performer_id,service,payment_method,status)
      values ($1,$1,$2,'consult','invoice','completed') returning id`,[customer.id,performer]))!.id;
    const own=await order(a.id),foreign=await order(b.id);
    const entry={requestId:randomUUID(),spentOn:dates.today,category:'fuel' as const,amountMinor:2000000000,orderId:own};
    const before=await performerExpensePeriod(t.db,a.id,dates.today,dates.tomorrow);
    assert.equal(before.totalMinor,null);assert.equal(before.coverage,'unknown');assert.equal(before.complete,false);
    const [x,y]=await Promise.all([recordPerformerExpense(t.db,a.id,entry),recordPerformerExpense(t.db,a.id,entry)]);
    assert.equal(x.id,y.id);
    await assert.rejects(()=>recordPerformerExpense(t.db,a.id,{...entry,amountMinor:1}));
    await assert.rejects(()=>recordPerformerExpense(t.db,a.id,{...entry,requestId:randomUUID(),orderId:foreign}));
    await assert.rejects(()=>recordPerformerExpense(t.db,a.id,{...entry,requestId:randomUUID(),spentOn:dates.tomorrow}));
    await assert.rejects(()=>recordPerformerExpense(t.db,a.id,{...entry,requestId:randomUUID(),amountMinor:0}));
    await assert.rejects(()=>recordPerformerExpense(t.db,customer.id,{...entry,requestId:randomUUID(),orderId:null}));
    await recordPerformerExpense(t.db,a.id,{...entry,requestId:randomUUID(),category:'materials',orderId:null});
    await recordPerformerExpense(t.db,a.id,{...entry,requestId:randomUUID(),spentOn:dates.yesterday,amountMinor:10,orderId:null});
    await recordPerformerExpense(t.db,b.id,{...entry,orderId:foreign,amountMinor:500});
    const result=await performerExpensePeriod(t.db,a.id,dates.today,dates.tomorrow);
    assert.equal(result.totalMinor,'4000000000');assert.equal(result.entries,'2');
    assert.equal(result.coverage,'self_reported_partial');assert.equal(result.complete,false);
    assert.deepEqual(result.categories,[{category:'fuel',amountMinor:'2000000000',entries:'1'},
      {category:'materials',amountMinor:'2000000000',entries:'1'}]);
    assert.equal((await performerExpensePeriod(t.db,b.id,dates.today,dates.tomorrow)).totalMinor,'500');
    assert.equal((await performerExpensePeriod(t.db,a.id,dates.yesterday,dates.today)).totalMinor,'10');
    assert.equal((await t.db.one<{count:string}>("select count(*)::text as count from ledger_entries where performer_id=$1",[a.id]))!.count,'0');
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[a.id]);
    await assert.rejects(()=>performerExpensePeriod(t.db,a.id,dates.today,dates.tomorrow));
    await assert.rejects(()=>recordPerformerExpense(t.db,a.id,entry));
  } finally {await t.close();}
});
