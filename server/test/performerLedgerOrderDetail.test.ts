import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { performerLedgerPeriod, performerLedgerOrderDetail } from '../src/services/performerLedgerPeriod.ts';

test('order detail reconciles own period movements including unallocated rows and bounded cursor', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const client=await t.login('+79996663441');
    const a=await t.login('+79996663442','master');
    const b=await t.login('+79996663443','master');
    const otherClient=await t.login('+79996663444');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А441АА178'},client.token));
    const v2=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А442АА178'},otherClient.token));
    const first=ok(await t.api('POST','/api/orders',{service:'consult',vehicleId:v.id},client.token)).order.id as string;
    const second=ok(await t.api('POST','/api/orders',{service:'consult',vehicleId:v2.id},otherClient.token)).order.id as string;
    const add=(actor:string,order:string|null,kind:string,amount:number,at='2026-11-29T12:00:00Z')=>t.db.query(
      "insert into ledger_entries(account,performer_id,order_id,kind,amount,created_at) values ('performer',$1,$2,$3,$4,$5)",[actor,order,kind,amount,at]);
    await add(a.id,first,'earning',2000000000);
    await add(a.id,first,'earning',2000000000);
    await add(a.id,second,'refund_charge',-20);
    await add(a.id,null,'payout',-500);
    await add(b.id,first,'earning',888);
    await add(a.id,second,'earning',999,'2026-11-29T21:00:00Z');
    const period={fromDate:'2026-11-29',untilDate:'2026-11-30'};
    const page=await performerLedgerOrderDetail(t.db,a.id,period,null,1);
    assert.equal(page.totalOrderGroups,'2');
    assert.equal(page.groups.length,1);
    assert.ok(page.nextAfterOrderId);
    assert.equal(page.unallocated?.payouts,'-500');
    const next=await performerLedgerOrderDetail(t.db,a.id,period,page.nextAfterOrderId,1);
    assert.equal(next.groups.length,1);
    assert.equal(next.nextAfterOrderId,null);
    const all=[...page.groups,...next.groups];
    assert.deepEqual(all.map(x=>x.orderId),[first,second].sort());
    assert.equal(all.find(x=>x.orderId===first)?.earnings,'4000000000');
    const total=await performerLedgerPeriod(t.db,a.id,period.fromDate,period.untilDate);
    assert.equal(all.reduce((s,x)=>s+BigInt(x.net),BigInt(page.unallocated!.net)).toString(),total.movements.net);
    const path='/api/performer/ledger/period/orders?fromDate=2026-11-29&untilDate=2026-11-30';
    const httpPage=ok(await t.api('GET',path+'&limit=1',undefined,a.token));
    assert.equal(httpPage.groups.length,1);
    assert.ok(httpPage.nextAfterOrderId);
    const httpNext=ok(await t.api('GET',path+'&limit=1&afterOrderId='+httpPage.nextAfterOrderId,undefined,a.token));
    assert.equal(httpNext.nextAfterOrderId,null);
    const own=ok(await t.api('GET',path,undefined,b.token));
    assert.equal(own.totalOrderGroups,'1');
    assert.equal(own.groups[0].earnings,'888');
    assert.equal(own.unallocated,null);
    for(const extra of ['&limit=101','&limit=0','&limit=1&limit=2','&afterOrderId=bad','&performerId='+a.id])
      assert.equal((await t.api('GET',path+extra,undefined,b.token)).status,400);
    assert.equal((await t.api('GET',path,undefined,client.token)).status,403);
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[a.id]);
    await assert.rejects(()=>performerLedgerOrderDetail(t.db,a.id,period));
  } finally { await t.close(); }
});
