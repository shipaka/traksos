import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {recordPerformerExpense,performerExpensePeriod,correctPerformerExpense,voidPerformerExpense} from '../src/services/performerExpenses.ts';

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

test('expense corrections and voids are atomic, replayable and never revive old totals', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const a=await t.login('+79996663471','master');
    const b=await t.login('+79996663472','master');
    const dates=(await t.db.one<{today:string;tomorrow:string;yesterday:string}>(`select
      (now() at time zone 'Europe/Moscow')::date::text as today,
      ((now() at time zone 'Europe/Moscow')::date+1)::text as tomorrow,
      ((now() at time zone 'Europe/Moscow')::date-1)::text as yesterday`))!;
    const input={requestId:randomUUID(),spentOn:dates.today,category:'fuel' as const,amountMinor:1500};
    const original=await recordPerformerExpense(t.db,a.id,input);
    const replacement={...input,requestId:randomUUID(),spentOn:dates.yesterday,amountMinor:2300,category:'tolls' as const};
    await assert.rejects(()=>correctPerformerExpense(t.db,b.id,original.id,replacement));
    await assert.rejects(()=>voidPerformerExpense(t.db,b.id,original.id));
    await assert.rejects(()=>correctPerformerExpense(t.db,a.id,original.id,{...replacement,spentOn:dates.tomorrow}));
    assert.equal((await performerExpensePeriod(t.db,a.id,dates.today,dates.tomorrow)).totalMinor,'1500');
    const [x,y]=await Promise.all([correctPerformerExpense(t.db,a.id,original.id,replacement),correctPerformerExpense(t.db,a.id,original.id,replacement)]);
    assert.equal(x.id,y.id);assert.equal(x.replacesExpenseId,original.id);assert.equal(x.voided,false);
    assert.equal((await recordPerformerExpense(t.db,a.id,input)).voided,true);
    assert.equal((await performerExpensePeriod(t.db,a.id,dates.today,dates.tomorrow)).totalMinor,null);
    assert.equal((await performerExpensePeriod(t.db,a.id,dates.yesterday,dates.today)).totalMinor,'2300');
    await assert.rejects(()=>correctPerformerExpense(t.db,a.id,original.id,{...replacement,requestId:randomUUID()}));
    await assert.rejects(()=>correctPerformerExpense(t.db,a.id,original.id,{...replacement,amountMinor:2400}));
    await assert.rejects(()=>recordPerformerExpense(t.db,a.id,replacement));
    await assert.rejects(()=>voidPerformerExpense(t.db,a.id,original.id));
    const [v1,v2]=await Promise.all([voidPerformerExpense(t.db,a.id,x.id),voidPerformerExpense(t.db,a.id,x.id)]);
    assert.equal(v1.voided,true);assert.deepEqual(v1,v2);
    assert.equal((await correctPerformerExpense(t.db,a.id,original.id,replacement)).voided,true);
    assert.equal((await performerExpensePeriod(t.db,a.id,dates.yesterday,dates.today)).totalMinor,null);
    assert.equal((await t.db.one<{count:string}>("select count(*)::text as count from performer_expenses where performer_id=$1",[a.id]))!.count,'2');
    assert.equal((await t.db.one<{count:string}>("select count(*)::text as count from ledger_entries where performer_id=$1",[a.id]))!.count,'0');
  } finally {await t.close();}
});
