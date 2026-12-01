import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('garage maintenance API rejects cross-owner access and stale edits, accepts explicit unknown', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996663901'),b=await t.login('+79996663902'),driver=await t.login('+79996663903','driver');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const path='/api/vehicles/'+car.id+'/maintenance-dates';
    const edit={kind:'maintenance',dueOn:'2027-02-15',expectedRevisionId:null};
    assert.deepEqual(ok(await t.api('GET',path,undefined,a.token)),{items:[]});
    assert.equal((await t.api('GET',path,undefined,b.token)).status,404);
    assert.equal((await t.api('PUT',path,edit,b.token)).status,404);
    assert.equal((await t.api('GET',path,undefined,driver.token)).status,403);
    assert.equal((await t.api('PUT',path,{...edit,ownerId:b.id},a.token)).status,400);
    assert.equal((await t.api('PUT',path,{...edit,dueOn:'2027-02-30'},a.token)).status,400);
    assert.equal((await t.api('PUT',path,{kind:'maintenance',dueOn:null},a.token)).status,400);
    const first=ok(await t.api('PUT',path,edit,a.token)).item;
    assert.equal(first.dueOn,edit.dueOn);
    const pair=await Promise.all([
      t.api('PUT',path,{...edit,dueOn:'2027-03-01',expectedRevisionId:first.id},a.token),
      t.api('PUT',path,{...edit,dueOn:'2027-03-02',expectedRevisionId:first.id},a.token),
    ]);
    assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
    const latest=ok(await t.api('GET',path,undefined,a.token)).items[0];
    const cleared=ok(await t.api('PUT',path,{...edit,dueOn:null,expectedRevisionId:latest.id},a.token)).item;
    assert.equal(cleared.dueOn,null);
    assert.equal((await t.api('PUT',path,edit,a.token)).status,409);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,b.id]);
    assert.equal((await t.api('GET',path,undefined,a.token)).status,404);
    assert.deepEqual(ok(await t.api('GET',path,undefined,b.token)),{items:[]});
  }finally{await t.close();}
});

test('reminder preferences are explicit and isolated to current owner', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996663911'),b=await t.login('+79996663912'),driver=await t.login('+79996663913','driver');
    const path='/api/fleet/maintenance-reminders';
    assert.deepEqual(ok(await t.api('GET',path,undefined,a.token)),{leadDays:[]});
    assert.equal((await t.api('GET',path,undefined,driver.token)).status,403);
    assert.equal((await t.api('PUT',path,{leadDays:[7],ownerId:b.id},a.token)).status,400);
    assert.equal((await t.api('PUT',path,{leadDays:[367]},a.token)).status,400);
    assert.deepEqual(ok(await t.api('PUT',path,{leadDays:[0,7,7]},a.token)),{leadDays:[7,0]});
    assert.deepEqual(ok(await t.api('GET',path,undefined,b.token)),{leadDays:[]});
    assert.deepEqual(ok(await t.api('PUT',path,{leadDays:[]},a.token)),{leadDays:[]});
    assert.deepEqual(ok(await t.api('GET',path,undefined,a.token)),{leadDays:[]});
  }finally{await t.close();}
});
