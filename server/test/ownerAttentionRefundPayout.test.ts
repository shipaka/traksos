import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readOwnerOperationalSources} from '../src/services/ownerAttentionDisputes.ts';

test('refunds requiring attention and failed payouts are read without changing finance records',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79991117771');
    const master=await t.login('+79991117772','master');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const expectedRefunds:string[]=[];
    const expectedPayouts:string[]=[];
    for(const [refundState,payoutState] of [['needs_review','failed'],['pending_manual_refund','pending'],['pending','processing'],['failed','paid']]){
      const order=(await t.db.one<{id:string}>(
        "insert into orders(client_id,created_by,performer_id,service,zone_id,status) values ($1,$1,$2,'electric','spb','accepted') returning id",[customer.id,master.id]))!;
      const payment=(await t.db.one<{id:string}>(
        "insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key) values ($1,'work',$2,10000,500,10500,'captured',$3,$4) returning id",
        [order.id,refundState==='pending_manual_refund'?'invoice':'card',refundState==='pending_manual_refund'?'invoice':'mock',order.id+':fixture']))!;
      const refund=(await t.db.one<{id:string}>(
        "insert into payment_refund_requests(payment_id,requested_by,idempotency_key,amount,source_account,reason,status) values ($1,$2,$3,100,'platform','private refund fixture',$4) returning id",
        [payment.id,admin.id,payment.id+':refund',refundState]))!;
      const payout=(await t.db.one<{id:string}>(
        "insert into payouts(order_id,performer_id,amount,commission,provider,status) values ($1,$2,9000,1000,'mock',$3) returning id",
        [order.id,master.id,payoutState]))!;
      if(['needs_review','pending_manual_refund'].includes(refundState))expectedRefunds.push('refund_'+payment.id+'_'+refund.id);
      if(payoutState==='failed')expectedPayouts.push(payout.id);
    }
    const before=await t.db.query('select id,status from payment_refund_requests order by id');
    const beforePayouts=await t.db.query('select id,status from payouts order by id');
    const out=await readOwnerOperationalSources(t.db,actor);
    assert.deepEqual(out.items.filter(x=>x.source==='payment_reconciliation').map(x=>x.id).sort(),expectedRefunds.sort());
    assert.deepEqual(out.items.filter(x=>x.source==='payout_reconciliation').map(x=>x.id),expectedPayouts);
    for(const source of ['payment_reconciliation','payout_reconciliation'])assert.equal(out.sources.find(s=>s.source===source)?.coverage,'partial');
    assert.equal(JSON.stringify(out).includes('private refund fixture'),false);
    assert.deepEqual(await t.db.query('select id,status from payment_refund_requests order by id'),before);
    assert.deepEqual(await t.db.query('select id,status from payouts order by id'),beforePayouts);
  }finally{await t.close();}
});
