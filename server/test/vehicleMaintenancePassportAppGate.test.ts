import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('passport is absent by default and legacy garage shape is retained',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996542261');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const garage=ok(await t.api('GET','/api/vehicles',undefined,a.token));
    assert.equal(garage.find((v:any)=>v.id===vehicle.id).maintenancePassportAvailable,undefined);
    const url='/api/vehicles/'+vehicle.id+'/maintenance-passport';
    assert.equal((await t.api('GET',url+'/capability',undefined,a.token)).status,404);
    assert.equal((await t.api('GET',url,undefined,a.token)).status,404);
  }finally{await t.close();}
});

test('opt-in passport real HTTP checks current ownership and historical payer',{timeout:60000},async()=>{
  const t=await setup({vehicleMaintenancePassportEnabled:true});
  try{
    const a=await t.login('+79996542262'),b=await t.login('+79996542263');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const order=await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,status,completed_at)
      values($1,$1,$2,'consult','completed','2026-11-21T12:00:00Z') returning id`,[a.id,vehicle.id]);
    assert.ok(order);
    const url='/api/vehicles/'+vehicle.id+'/maintenance-passport';
    const garage=ok(await t.api('GET','/api/vehicles',undefined,a.token));
    assert.equal(garage.find((v:any)=>v.id===vehicle.id).maintenancePassportAvailable,true);
    assert.equal((await t.api('GET',url+'/capability')).status,401);
    assert.deepEqual(ok(await t.api('GET',url+'/capability',undefined,a.token)),{enabled:true});
    assert.deepEqual(ok(await t.api('GET',url+'/capability',undefined,b.token)),{enabled:false});
    assert.equal((await t.api('GET',url,undefined,b.token)).status,404);
    assert.equal(ok(await t.api('GET',url,undefined,a.token)).items[0].id,order.id);
    assert.equal(ok(await t.api('GET',url+'/order/'+order.id,undefined,a.token)).id,order.id);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[vehicle.id,b.id]);
    assert.deepEqual(ok(await t.api('GET',url+'/capability',undefined,a.token)),{enabled:false});
    assert.deepEqual(ok(await t.api('GET',url+'/capability',undefined,b.token)),{enabled:true});
    assert.equal((await t.api('GET',url,undefined,a.token)).status,404);
    assert.deepEqual(ok(await t.api('GET',url,undefined,b.token)).items,[]);
    assert.equal((await t.api('GET',url+'/order/'+order.id,undefined,b.token)).status,404);
  }finally{await t.close();}
});
