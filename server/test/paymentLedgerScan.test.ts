import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {scanPaymentLedgerPage} from '../src/services/paymentLedgerScan.ts';

test('internal scan pages by payment identity, respects Moscow creation boundaries and reports unknown separately', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996663951');
    const order=ok(await t.api('POST','/api/orders',{service:'consult'},owner.token)).order;
    const make=async(n:number,when:string,status='captured')=>{
      const id='00000000-0000-4000-8000-'+String(n).padStart(12,'0');
      await t.db.query(`insert into payments(id,order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key,created_at)
        values($1,$2,'consult','invoice',10000,500,10500,$3,'manual',$4,$5::timestamptz)`,
        [id,order.id,status,'scan-fixture-'+n,when]);
      return id;
    };
    const a=await make(1,'2026-11-28T21:00:00Z');
    const b=await make(2,'2026-11-29T20:59:59Z');
    await make(3,'2026-11-29T12:00:00Z');
    await make(4,'2026-11-29T21:00:00Z');
    await make(5,'2026-11-28T20:59:59Z');
    await make(6,'2026-11-29T12:00:00Z','pending');
    for(const [id,fee] of [[a,1001],[b,1000]] as const){
      await t.db.query(`insert into ledger_entries(order_id,payment_id,account,kind,amount)
        values($1,$2,'client','payment',-10500),($1,$2,'performer','earning',9500),($1,$2,'platform','fee',$3)`,[order.id,id,fee]);
    }
    const period={fromDate:'2026-11-29',untilDate:'2026-11-30',limit:2};
    const first=await scanPaymentLedgerPage(t.db,period);
    assert.deepEqual(first.counts,{unknown:0,inconsistent:1,internally_linked:1});
    assert.equal(first.examined,2);assert.equal(first.hasMore,true);assert.equal(first.nextPaymentId,b);
    assert.equal(first.bankOutcomeConfirmed,false);assert.equal(first.coverage,'partial');
    const last=await scanPaymentLedgerPage(t.db,{...period,afterPaymentId:first.nextPaymentId});
    assert.deepEqual(last.counts,{unknown:1,inconsistent:0,internally_linked:0});
    assert.equal(last.hasMore,false);assert.equal(last.nextPaymentId,null);
    await scanPaymentLedgerPage(t.db,period);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from payment_ledger_exception_cases'))?.n,1);
    for(const invalid of [{...period,fromDate:'2026-02-30'},{...period,untilDate:period.fromDate},{...period,limit:101},{...period,afterPaymentId:'bad'}])
      await assert.rejects(()=>scanPaymentLedgerPage(t.db,invalid),{status:400});
  }finally{await t.close();}
});
