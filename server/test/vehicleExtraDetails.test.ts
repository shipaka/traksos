import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup,ok } from './helpers.ts';

test('optional vehicle details: owner can change or clear, driver and stranger cannot',async()=>{
  const t=await setup();
  try {
    const owner=await t.login('+79997771231');
    const stranger=await t.login('+79997771232');
    const driver=await t.login('+79997771233','driver');
    const car=ok(await t.api('POST','/api/vehicles',
      {brand:'Renault',model:'Premium',year:2010},owner.token));
    const id=car.id;
    const found=ok(await t.api('PATCH','/api/vehicles/'+id+'/details',{
      vin:'VF611MTA000123456',engine:'DXi 11',configurationNotes:'Установлен другой редуктор'
    },owner.token));
    assert.equal(found.vin,'VF611MTA000123456');
    assert.equal(found.engine,'DXi 11');
    assert.equal(found.configuration_notes,'Установлен другой редуктор');
    const own=ok(await t.api('GET','/api/vehicles',undefined,owner.token));
    assert.equal(own.find((x:any)=>x.id===id)?.vin,found.vin);
    assert.equal((await t.api('PATCH','/api/vehicles/'+id+'/details',
      {vin:'1'},owner.token)).status,400);
    assert.equal((await t.api('PATCH','/api/vehicles/'+id+'/details',
      {vin:null},stranger.token)).status,404);
    await t.db.query('update users set owner_id=$2 where id=$1',[driver.id,owner.id]);
    assert.equal((await t.api('PATCH','/api/vehicles/'+id+'/details',
      {engine:'подмена'},driver.token)).status,403);
    const cleared=ok(await t.api('PATCH','/api/vehicles/'+id+'/details',
      {vin:null,engine:null,configurationNotes:null},owner.token));
    assert.equal(cleared.vin,null);
    assert.equal(cleared.engine,null);
  }finally{await t.close();}
});

test('garage creation request identity is owner scoped and survives retry and deletion',async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79997771234');
    const other=await t.login('+79997771235');
    const requestId='cc09291c-2292-44d1-866e-5d5163c5a5bb';
    const payload={brand:'Volvo',model:'FH',year:2018,plate:'A123AA78',requestId};
    const results=await Promise.all([
      t.api('POST','/api/vehicles',payload,owner.token),
      t.api('POST','/api/vehicles',payload,owner.token)
    ]);
    const first=ok(results[0]),second=ok(results[1]);
    assert.equal(first.id,second.id);
    const rows=ok(await t.api('GET','/api/vehicles',undefined,owner.token));
    assert.equal(rows.filter((x:any)=>x.id===first.id).length,1);
    assert.equal(rows.filter((x:any)=>x.plate===payload.plate).length,1);
    const changed=await t.api('POST','/api/vehicles',{...payload,model:'FM'},owner.token);
    assert.equal(changed.status,409);
    const independent=ok(await t.api('POST','/api/vehicles',{...payload,requestId:'dbf2f15a-9b26-48ac-b52a-6123435beaba'},owner.token));
    assert.notEqual(independent.id,first.id);
    const foreign=ok(await t.api('POST','/api/vehicles',payload,other.token));
    assert.notEqual(foreign.id,first.id);
    ok(await t.api('DELETE','/api/vehicles/'+first.id,undefined,owner.token));
    assert.equal((await t.api('POST','/api/vehicles',payload,owner.token)).status,409);
    const final=ok(await t.api('GET','/api/vehicles',undefined,owner.token));
    assert.equal(final.some((x:any)=>x.id===first.id),false);
    assert.equal(final.filter((x:any)=>x.plate===payload.plate).length,1);
  }finally{await t.close();}
});
