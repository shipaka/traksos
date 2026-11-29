import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { performerLedgerPeriod, performerLedgerComparison } from '../src/services/performerLedgerPeriod.ts';

test('period totals use canonical ledger, exact amounts, MSK bounds and performer scope', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const master=await t.login('+79996663401','master');
    const other=await t.login('+79996663402','master');
    const add=(id:string,kind:string,amount:number,at:string,account='performer')=>t.db.query(
      'insert into ledger_entries(account,performer_id,kind,amount,created_at) values ($1,$2,$3,$4,$5)',[account,id,kind,amount,at]);
    const start='2026-11-28T21:00:00Z', last='2026-11-29T20:59:59Z';
    await add(master.id,'earning',1500000000,start);
    await add(master.id,'earning',1500000000,last);
    await add(master.id,'payout',-1000,start);
    await add(master.id,'refund_charge',-20,start);
    await add(master.id,'adjustment',30,start);
    await add(master.id,'points',40,start);
    await add(master.id,'cash_commission',-50,start);
    await add(master.id,'cash_commission_paid',10,start);
    await add(master.id,'payment',1,start);
    await add(master.id,'earning',999,'2026-11-28T20:59:59Z');
    await add(master.id,'earning',999,'2026-11-29T21:00:00Z');
    await add(other.id,'earning',999,start);
    await add(master.id,'commission',999,start,'platform');
    const report=await performerLedgerPeriod(t.db,master.id,'2026-11-29','2026-11-30');
    assert.deepEqual(report.movements,{earnings:'3000000000',payouts:'-1000',adjustments:'30',refundCharges:'-20',points:'40',
      legacyCashCommission:'-50',legacyCashCommissionPaid:'10',other:'1',net:'2999999011',entries:'9',otherEntries:'1'});
    assert.equal(report.bankReceiptConfirmed,false);
    assert.equal(report.expenseCoverage,'unknown');
    const next=await performerLedgerPeriod(t.db,master.id,'2026-11-30','2026-12-01');
    assert.equal(next.movements.earnings,'999');
    const empty=await performerLedgerPeriod(t.db,master.id,'2026-12-01','2026-12-02');
    assert.equal(empty.movements.net,'0');
    assert.equal(empty.movements.otherEntries,'0');
  } finally { await t.close(); }
});

test('invalid dates and revoked, blocked, deleted or non-performer actors fail closed', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const master=await t.login('+79996663411','master');
    const client=await t.login('+79996663412');
    const report=(id:string)=>performerLedgerPeriod(t.db,id,'2026-11-29','2026-11-30');
    for(const [from,until] of [['2026-02-30','2026-03-02'],['2026-11-29','2026-11-29'],['2026-12-01','2026-11-01'],['2025-01-01','2026-11-01']])
      await assert.rejects(()=>performerLedgerPeriod(t.db,master.id,from!,until!));
    await assert.rejects(()=>report(client.id));
    await t.db.query("update users set status='blocked' where id=$1",[master.id]);
    await assert.rejects(()=>report(master.id));
    await t.db.query("update users set status='active',deleted_at=now() where id=$1",[master.id]);
    await assert.rejects(()=>report(master.id));
    await t.db.query("update users set deleted_at=null,roles=array['client']::text[] where id=$1",[master.id]);
    await assert.rejects(()=>report(master.id));
  } finally { await t.close(); }
});

test('comparison uses two MSK periods, a single snapshot, exact strings and explicit overlap', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const master=await t.login('+79996663421','master');
    const other=await t.login('+79996663422','master');
    const add=(id:string,kind:string,amount:number,at:string)=>t.db.query(
      'insert into ledger_entries(account,performer_id,kind,amount,created_at) values (\'performer\',$1,$2,$3,$4)',[id,kind,amount,at]);
    await add(master.id,'earning',2000000000,'2026-11-28T21:00:00Z');
    await add(master.id,'earning',2000000000,'2026-11-29T20:59:59Z');
    await add(master.id,'payout',-500,'2026-11-29T21:00:00Z');
    await add(other.id,'earning',777,'2026-11-29T12:00:00Z');
    const day={fromDate:'2026-11-29',untilDate:'2026-11-30'};
    const next={fromDate:'2026-11-30',untilDate:'2026-12-01'};
    let calls=0;
    const snapshot={query: async <T>(sql:string,params?:unknown[])=>{calls++;return t.db.query<T>(sql,params);},
      one:t.db.one.bind(t.db)};
    const report=await performerLedgerComparison(snapshot,master.id,day,next);
    assert.equal(calls,1);
    assert.equal(report.current.movements.earnings,'4000000000');
    assert.equal(report.reference.movements.payouts,'-500');
    assert.equal(report.reference.movements.earnings,'0');
    assert.equal(report.periodsOverlap,false);
    assert.equal(report.current.bankReceiptConfirmed,false);
    assert.equal(report.reference.expenseCoverage,'unknown');
    assert.deepEqual(report.current,await performerLedgerPeriod(t.db,master.id,day.fromDate,day.untilDate));
    const overlap=await performerLedgerComparison(t.db,master.id,day,{fromDate:day.fromDate,untilDate:next.untilDate});
    assert.equal(overlap.periodsOverlap,true);
    assert.equal(overlap.reference.movements.net,'3999999500');
    const empty=await performerLedgerComparison(t.db,master.id,next,{fromDate:'2026-12-01',untilDate:'2026-12-02'});
    assert.equal(empty.reference.movements.entries,'0');
    await assert.rejects(()=>performerLedgerComparison(t.db,master.id,day,{fromDate:'2026-02-30',untilDate:'2026-03-02'}));
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[master.id]);
    await assert.rejects(()=>performerLedgerComparison(t.db,master.id,day,next));
  } finally { await t.close(); }
});
