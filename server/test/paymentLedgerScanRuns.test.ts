import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {createPaymentLedgerScanRun,advancePaymentLedgerScanRun} from '../src/services/paymentLedgerScanRuns.ts';

test('scan run checkpoints serialize pages and retry without counting twice', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996663961');
    const order=ok(await t.api('POST','/api/orders',{service:'consult'},owner.token)).order;
    for(let n=1;n<=2;n++){
      const id='00000000-0000-4000-8000-'+String(n).padStart(12,'0');
      await t.db.query(`insert into payments(id,order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key,created_at)
        values($1,$2,'consult','invoice',10000,500,10500,'captured','manual',$3,'2026-11-29T12:00:00Z')`,[id,order.id,'run-fixture-'+n]);
      if(n===1)await t.db.query(`insert into ledger_entries(order_id,payment_id,account,kind,amount)
        values($1,$2,'client','payment',-10500),($1,$2,'performer','earning',9500),($1,$2,'platform','fee',1001)`,[order.id,id]);
    }
    const id='00000000-0000-4000-9000-000000000001';
    const input={fromDate:'2026-11-29',untilDate:'2026-11-30',batchSize:1};
    assert.equal((await createPaymentLedgerScanRun(t.db,id,input)).state,'pending');
    await assert.rejects(()=>createPaymentLedgerScanRun(t.db,id,{...input,batchSize:2}),{status:409});
    // Reject the checkpoint after its observation writes. The transaction
    // must roll back both the new case and progress, then permit retry.
    await t.db.exec("alter table payment_ledger_scan_runs add constraint test_reject_checkpoint check(page_version=0)");
    await assert.rejects(()=>advancePaymentLedgerScanRun(t.db,id,0));
    assert.equal((await createPaymentLedgerScanRun(t.db,id,input)).pageVersion,0);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from payment_ledger_exception_cases'))?.n,0);
    await t.db.exec("alter table payment_ledger_scan_runs drop constraint test_reject_checkpoint");
    const pair=await Promise.all([advancePaymentLedgerScanRun(t.db,id,0),advancePaymentLedgerScanRun(t.db,id,0)]);
    assert.equal(pair.filter(x=>x.advanced).length,1);
    const saved=await createPaymentLedgerScanRun(t.db,id,input);
    assert.equal(saved.pageVersion,1);assert.equal(saved.inconsistentCount,'1');
    assert.equal(saved.state,'running');
    const next=await advancePaymentLedgerScanRun(t.db,id,1);
    assert.equal(next.run.state,'exhausted');assert.equal(next.run.unknownCount,'1');
    assert.equal(next.run.inconsistentCount,'1');assert.equal(next.run.bankOutcomeConfirmed,false);
    assert.equal((await advancePaymentLedgerScanRun(t.db,id,1)).advanced,false);
    assert.equal((await advancePaymentLedgerScanRun(t.db,id,2)).advanced,false);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from payment_ledger_exception_cases'))?.n,1);
  }finally{await t.close();}
});
