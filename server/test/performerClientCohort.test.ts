import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';

test('performer report counts observed new and returning payers once per period without identities', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const master=await t.login('+79996664501','master');
    const foreign=await t.login('+79996664502','master');
    const old=await t.login('+79996664503');
    const fresh=await t.login('+79996664504');
    const outside=await t.login('+79996664505');
    const prev='2026-11-28T20:59:59Z', first='2026-11-28T21:00:00Z';
    const last='2026-11-29T20:59:59Z', next='2026-11-29T21:00:00Z';
    const add=(payer:string,at:string|null,performer=master.id,status='completed')=>t.db.query(
      `insert into orders(client_id,created_by,performer_id,service,status,completed_at)
        values ($1,$1,$2,'electric',$3,$4)`,[payer,performer,status,at]);
    await add(old.id,prev);
    await add(old.id,first);
    await add(old.id,last);
    await add(fresh.id,prev,foreign.id);
    await add(fresh.id,prev,master.id,'cancelled');
    await add(fresh.id,first);
    await add(fresh.id,last);
    await add(outside.id,next);
    await add(outside.id,null);
    const path='/api/performer/ledger/period?fromDate=2026-11-29&untilDate=2026-11-30';
    const res=await t.api('GET',path+'&referenceFromDate=2026-11-30&referenceUntilDate=2026-12-01',undefined,master.token);
    assert.equal(res.status,200);
    assert.deepEqual(res.body.current.clientActivity,{
      distinctPayers:'2',firstObservedPayers:'1',returningPayers:'1',multipleOrdersInPeriod:'2',
      unclassifiedOrders:'0',basis:'observed_completed_orders',historyCoverage:'unknown'});
    assert.deepEqual(res.body.reference.clientActivity,{
      distinctPayers:'1',firstObservedPayers:'1',returningPayers:'0',multipleOrdersInPeriod:'0',
      unclassifiedOrders:'0',basis:'observed_completed_orders',historyCoverage:'unknown'});
    assert.equal(res.body.current.orderActivity.completedOrders,'4');
    assert.equal(res.body.current.bankReceiptConfirmed,false);
    for(const id of [old.id,fresh.id,outside.id]) assert.ok(!JSON.stringify(res.body).includes(id));
    const other=await t.api('GET',path,undefined,foreign.token);
    assert.equal(other.status,200);
    assert.equal(other.body.clientActivity.distinctPayers,'0');
    assert.equal(other.body.clientActivity.returningPayers,'0');
    assert.equal((await t.api('GET',path,undefined,old.token)).status,403);
    assert.equal((await t.api('GET',path+'&performerId='+foreign.id,undefined,master.token)).status,400);
    await t.db.query("update users set status='blocked' where id=$1",[master.id]);
    assert.equal((await t.api('GET',path,undefined,master.token)).status,403);
  } finally { await t.close(); }
});
