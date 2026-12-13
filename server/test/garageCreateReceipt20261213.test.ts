import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

test('garage creation receipt is visible only to its owner and never recreates a deleted vehicle',async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79997809521'), other=await t.login('+79997809522'),driver=await t.login('+79997809523');
    const req=randomUUID(), path='/api/vehicles/create-receipts/'+req;
    const pending=()=>t.api('GET',path,undefined,owner.token);
    assert.deepEqual(ok(await pending()),{state:'missing'});
    const form={brand:'Scania',model:'R',year:2019,plate:'А001АА78',requestId:req};
    const same=()=>t.api('POST','/api/vehicles',form,owner.token);
    const [a,b]=await Promise.all([same(),same()]);
    assert.equal(ok(a).id,ok(b).id);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from vehicles where owner_id=$1',[owner.id]))?.n,1);
    assert.deepEqual(ok(await pending()),{state:'saved',vehicleId:ok(a).id});
    assert.deepEqual(ok(await t.api('GET',path,undefined,other.token)),{state:'missing'});
    await t.db.query("update users set owner_id=$2,roles=array['client','driver']::text[] where id=$1",[driver.id,owner.id]);
    assert.equal((await t.api('GET',path,undefined,driver.token)).status,403);
    assert.equal((await t.api('GET','/api/vehicles/create-receipts/invalid',undefined,owner.token)).status,400);
    assert.equal((await t.api('POST','/api/vehicles',{...form,model:'P'},owner.token)).status,409);
    await t.db.query('delete from vehicles where id=$1',[ok(a).id]);
    assert.deepEqual(ok(await pending()),{state:'removed'});
    assert.equal((await same()).status,409);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from vehicles where owner_id=$1',[owner.id]))?.n,0);
  }finally{await t.close();}
});
