import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

const report='/api/fleet/cost-comparison',cap=report+'/capability';
const periods=[{from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}];
test('fleet cost HTTP routes are absent by default even if passport is enabled',{timeout:60000},async()=>{
  const t=await setup({vehicleMaintenancePassportEnabled:true});
  try{
    const a=await t.login('+79996542361');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    assert.equal((await t.api('GET',cap,undefined,a.token)).status,404);
    assert.equal((await t.api('POST',report,{vehicleIds:[v.id],periods},a.token)).status,404);
    assert.deepEqual(ok(await t.api('GET','/api/vehicles/'+v.id+'/maintenance-passport/capability',undefined,a.token)),{enabled:true});
  }finally{await t.close();}
});

test('both independently enabled fleet modules preserve HTTP and historical payer scope',{timeout:90000},async()=>{
  const t=await setup({fleetCostComparisonEnabled:true,vehicleMaintenancePassportEnabled:true});
  try{
    const a=await t.login('+79996542362'),b=await t.login('+79996542363');
    assert.equal((await t.api('GET',cap)).status,401);
    assert.deepEqual(ok(await t.api('GET',cap,undefined,a.token)),{enabled:false});
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const input={vehicleIds:[v.id],periods},passport='/api/vehicles/'+v.id+'/maintenance-passport';
    const order=await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,status,completed_at)
      values($1,$1,$2,'electric','completed','2026-10-02T09:00:00Z') returning id`,[a.id,v.id]);
    assert.ok(order);
    for(const [kind,amount] of [['payment',-1200],['refund',200]] as const)
      await t.db.query(`insert into ledger_entries(order_id,account,kind,amount,note,created_at)
        values($1,'client',$2,$3,'fixture private note','2026-10-02T09:00:00Z')`,[order.id,kind,amount]);
    assert.deepEqual(ok(await t.api('GET',cap,undefined,a.token)),{enabled:true});
    assert.equal((await t.api('POST',report,input)).status,401);
    assert.equal((await t.api('POST',report,input,b.token)).status,403);
    assert.equal((await t.api('POST',report,{...input,payerId:b.id},a.token)).status,400);
    const value=ok(await t.api('POST',report,input,a.token));
    assert.equal(value.source,'order_ledger');
    assert.equal(value.bankVerified,false);
    assert.equal(value.periods[0].coverage.actual,'partial');
    assert.equal(value.periods[0].vehicles[0].actualObservedKopecks,'1000');
    assert.equal(value.periods[0].vehicles[0].actualTotalKopecks,null);
    assert.ok(!JSON.stringify(value).includes('fixture private note'));
    assert.equal(ok(await t.api('GET',passport,undefined,a.token)).items[0].id,order.id);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v.id,b.id]);
    assert.deepEqual(ok(await t.api('GET',cap,undefined,a.token)),{enabled:false});
    assert.equal((await t.api('POST',report,input,a.token)).status,403);
    assert.deepEqual(ok(await t.api('GET',cap,undefined,b.token)),{enabled:true});
    const transferred=ok(await t.api('POST',report,input,b.token));
    assert.equal(transferred.periods[0].vehicles[0].actualTotalKopecks,null);
    assert.deepEqual(transferred.periods[0].vehicles[0].breakdown,[]);
    assert.ok(!JSON.stringify(transferred).includes(a.id));
    assert.deepEqual(ok(await t.api('GET',passport,undefined,b.token)).items,[]);
  }finally{await t.close();}
});
