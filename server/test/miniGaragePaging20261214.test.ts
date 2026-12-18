import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

test('web Mini garage: 101 vehicles, exact lookup and bounded pages preserve fleet scope', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996667201');
    const outsider=await t.login('+79996667202');
    const driver=await t.login('+79996667203','driver');
    // Synthetic fleet in isolated test DB; fixed ordering, no real vehicles.
    await t.db.query(`insert into vehicles(owner_id,brand,model,year,plate,created_at)
      select $1,'Scania','R',2016,'MINI-'||n,now()+n*interval '1 second'
      from generate_series(1,101) as n`,[owner.id]);
    const last=await t.db.one<{id:string}>(
      "select id from vehicles where owner_id=$1 and plate='MINI-101'",[owner.id]);
    assert.ok(last);
    const id=last.id;
    const first=ok(await t.api('GET','/api/me/mini-garage',undefined,owner.token));
    assert.equal(first.items.length,100);
    assert.equal(first.nextOffset,100);
    assert.equal(first.items.some((v:{id:string})=>v.id===id),false);
    const next=ok(await t.api('GET','/api/me/mini-garage?offset=100',undefined,owner.token));
    assert.equal(next.items.length,1);
    assert.equal(next.items[0].id,id);
    assert.equal(next.nextOffset,null);
    assert.equal(new Set([...first.items,...next.items].map((v:{id:string})=>v.id)).size,101);
    const exactPath='/api/me/mini-garage?vehicleId='+id;
    const exact=ok(await t.api('GET',exactPath,undefined,owner.token));
    assert.deepEqual(exact.items,next.items);
    assert.equal(exact.nextOffset,null);
    assert.equal((await t.api('GET',exactPath,undefined,outsider.token)).status,404);
    assert.equal((await t.api('GET','/api/me/mini-garage?vehicleId='+randomUUID(),undefined,owner.token)).status,404);
    assert.equal((await t.api('GET','/api/me/mini-garage?offset=-1',undefined,owner.token)).status,400);
    assert.equal((await t.api('GET','/api/me/mini-garage?offset=',undefined,owner.token)).status,400);
    assert.equal((await t.api('GET',exactPath+'&offset=0',undefined,owner.token)).status,400);
    assert.equal((await t.api('GET','/api/me/mini-garage?vehicleId=bad',undefined,owner.token)).status,400);
    // Test only the existing owner/assigned-driver scope, including revocation.
    await t.db.query('update users set owner_id=$1 where id=$2',[owner.id,driver.id]);
    await t.db.query('update vehicles set driver_id=$1 where id=$2',[driver.id,id]);
    const ownDriverPage=ok(await t.api('GET','/api/me/mini-garage',undefined,driver.token));
    assert.deepEqual(ownDriverPage.items.map((v:{id:string})=>v.id),[id]);
    assert.deepEqual(ok(await t.api('GET',exactPath,undefined,driver.token)).items,exact.items);
    assert.equal((await t.api('GET','/api/me/mini-garage?vehicleId='+first.items[0].id,undefined,driver.token)).status,404);
    await t.db.query('update vehicles set driver_id=null where id=$1',[id]);
    assert.equal((await t.api('GET',exactPath,undefined,driver.token)).status,404);
  }finally{await t.close();}
});
