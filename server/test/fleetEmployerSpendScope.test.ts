import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('same-month employer change isolates driver expenditure, limits and original payer', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const a=await t.login('+79996663501');
    const b=await t.login('+79996663502');
    const driver=await t.login('+79996663503','driver');
    const va=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А351АА178'},a.token));
    const vb=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А352АА178'},b.token));
    const fleet=async(owner:{token:string})=>ok(await t.api('GET','/api/fleet',undefined,owner.token));
    const rules=async()=>ok(await t.api('GET','/api/fleet/rules',undefined,driver.token));
    const qrA=(await fleet(a)).cars[0].qrCode;
    const qrB=(await fleet(b)).cars[0].qrCode;
    ok(await t.api('PUT','/api/fleet',{mode:'approve'},a.token));
    ok(await t.api('PUT','/api/fleet',{mode:'limit',perMonth:1000000},b.token));
    ok(await t.api('POST','/api/qr/'+qrA+'/join',{},driver.token));
    const old=ok(await t.api('POST','/api/orders',{service:'consult',vehicleId:va.id},driver.token)).order;
    assert.equal(old.status,'awaiting_owner');
    // Synthetic closed order; this test is about the ledger-independent limit,
    // not a claim that an actual service or bank payment has occurred.
    await t.db.query("update orders set status='completed',completed_at=now(),created_at=now(),call_out_amount=2000000,work_amount=0 where id=$1",[old.id]);
    assert.equal((await rules()).monthSpent,2000000);
    assert.equal((await fleet(a)).cars[0].driver.monthSpent,2000000);
    ok(await t.api('POST',`/api/fleet/vehicles/${va.id}/new-qr`,{},a.token));
    assert.equal(await rules(),null);
    ok(await t.api('POST','/api/qr/'+qrB+'/join',{},driver.token));
    assert.equal((await rules()).monthSpent,0,'old employer spending must not consume new employer limit');
    assert.equal((await fleet(b)).cars[0].driver.monthSpent,0,'new employer must not receive old employer spending');
    const fresh=ok(await t.api('POST','/api/orders',{service:'consult',vehicleId:vb.id},driver.token)).order;
    assert.notEqual(fresh.status,'awaiting_owner','old employer spending cannot trigger approval in the new fleet');
    await t.db.query("update orders set status='completed',completed_at=now(),created_at=now(),call_out_amount=150000,work_amount=0 where id=$1",[fresh.id]);
    assert.equal((await rules()).monthSpent,150000);
    assert.equal((await fleet(b)).cars[0].driver.monthSpent,150000);
    const original=await t.db.one<{client_id:string;created_by:string}>('select client_id,created_by from orders where id=$1',[old.id]);
    assert.deepEqual(original,{client_id:a.id,created_by:driver.id},'the original order history remains with original payer');
    assert.equal((await fleet(a)).cars[0].driver,null);
  } finally {await t.close();}
});
