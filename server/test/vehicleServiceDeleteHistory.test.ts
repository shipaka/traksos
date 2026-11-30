import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('garage deletion preserves insurance and inspection history and existing driver assignment', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const owner=await t.login('+79996665231');
    const outsider=await t.login('+79996665232');
    const driver=await t.login('+79996665233','driver');
    const create=async(plate:string)=>ok(await t.api('POST','/api/vehicles',{
      brand:'Scania',model:'R',year:2018,plate,
    },owner.token));
    const insured=await create('А931АА178');
    const inspected=await create('А932АА178');
    const plain=await create('А933АА178');
    const fleet=ok(await t.api('GET','/api/fleet',undefined,owner.token));
    const qr=fleet.cars.find((v:any)=>v.id===insured.id)?.qrCode;
    assert.ok(qr);
    ok(await t.api('POST',`/api/qr/${qr}/join`,{},driver.token));

    // Synthetic historical insurance row: no provider call or issued policy.
    const insurance=(await t.db.one<{id:string}>(`insert into vehicle_service_requests
      (owner_id,requested_by,vehicle_id,kind,status,comment)
      values ($1,$1,$2,'insurance','cancelled','fixture') returning id`,
      [owner.id,insured.id]))!;
    const inspection=ok(await t.api('POST','/api/vehicle-service-requests',{
      vehicleId:inspected.id,kind:'inspection',comment:'Проверка',
    },owner.token));
    const before=await t.db.query(`select id,owner_id,requested_by,vehicle_id,kind,status,comment
      from vehicle_service_requests where id in ($1,$2) order by id`,[insurance.id,inspection.id]);
    assert.equal(before.length,2);

    for(const car of [insured,inspected]){
      const url='/api/vehicles/'+car.id;
      assert.equal((await t.api('DELETE',url,undefined,outsider.token)).status,404);
      assert.equal((await t.api('DELETE',url,undefined,driver.token)).status,403);
      for(let attempt=0;attempt<2;attempt++){
        const denied=await t.api('DELETE',url,undefined,owner.token);
        assert.equal(denied.status,409);
        assert.equal(denied.body.error,'vehicle_service_history_retained');
      }
      assert.ok(await t.db.one('select id from vehicles where id=$1',[car.id]));
    }
    assert.deepEqual(await t.db.query(`select id,owner_id,requested_by,vehicle_id,kind,status,comment
      from vehicle_service_requests where id in ($1,$2) order by id`,[insurance.id,inspection.id]),before);
    assert.deepEqual(await t.db.one('select driver_id from vehicles where id=$1',[insured.id]),{driver_id:driver.id});
    assert.deepEqual(await t.db.one('select owner_id from users where id=$1',[driver.id]),{owner_id:owner.id});
    const history=ok(await t.api('GET','/api/vehicles/'+inspected.id+'/service-history',undefined,owner.token));
    assert.ok(history.some((r:any)=>r.id===inspection.id));
    assert.equal((await t.api('DELETE','/api/vehicles/'+plain.id,undefined,owner.token)).status,200);
    assert.equal(await t.db.one('select id from vehicles where id=$1',[plain.id]),null);
  }finally{await t.close();}
});
