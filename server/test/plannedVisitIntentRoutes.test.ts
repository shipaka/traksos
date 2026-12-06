import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

const root='/api/planned-visits/intents';
test('planned visit pilot is not exposed by default',async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79997812001');
    assert.equal(ok(await t.api('GET','/api/me',undefined,owner.token)).plannedVisitPilotEnabled,undefined);
    assert.equal((await t.api('GET',root,undefined,owner.token)).status,404);
  }finally{await t.close();}
});
test('pilot permits only scoped preliminary requests and owner decisions, never dispatch or charge',async()=>{
  const t=await setup({plannedVisitPilotEnabled:true});
  try{
    const owner=await t.login('+79997812002'),driver=await t.login('+79997812003'),other=await t.login('+79997812004');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А124АА178'},owner.token)).id;
    const qr=ok(await t.api('GET','/api/fleet',undefined,owner.token)).cars[0].qrCode;
    ok(await t.api('POST','/api/qr/'+qr+'/join',{},driver.token));
    assert.equal(ok(await t.api('GET','/api/me',undefined,driver.token)).plannedVisitPilotEnabled,true);
    const payload={vehicleId:vehicle,service:'diag',startsAt:'2026-12-12T08:00:00Z',endsAt:'2026-12-12T10:00:00Z',requestKey:'planned_http_test_001'};
    const tables=['orders','payments','order_dispatch','performer_time_reservations'];
    const counts=()=>Promise.all(tables.map(async name=>(await t.db.one<{n:number}>('select count(*)::int as n from '+name))!.n));
    const baseline=await counts();
    assert.equal((await t.api('GET',root)).status,401);
    assert.equal((await t.api('POST',root,payload,other.token)).status,403);
    const row=ok(await t.api('POST',root,payload,driver.token));
    assert.equal(row.kind,'planned_intent');assert.equal(row.status,'awaiting_owner');
    assert.deepEqual(Object.keys(row).sort(),['id','kind','status','version']);
    assert.deepEqual(ok(await t.api('POST',root,payload,driver.token)),row);
    assert.equal(ok(await t.api('GET',root,undefined,other.token)).items.length,0);
    assert.equal(ok(await t.api('GET',root,undefined,owner.token)).items[0].id,row.id);
    assert.equal((await t.api('GET',root+'?page=1&page=2',undefined,owner.token)).status,400);
    assert.equal((await t.api('POST',root+'/'+row.id+'/decision',{version:1,allow:true},driver.token)).status,404);
    const allowed=ok(await t.api('POST',root+'/'+row.id+'/decision',{version:1,allow:true},owner.token));
    assert.equal(allowed.status,'owner_allowed');assert.equal(allowed.version,2);
    assert.equal(ok(await t.api('GET',root+'?status=owner_allowed',undefined,driver.token)).items[0].id,row.id);
    assert.deepEqual(await counts(),baseline);
    ok(await t.api('POST','/api/qr/'+qr+'/join',{},other.token));
    assert.equal(ok(await t.api('GET',root,undefined,driver.token)).items.length,0);
  }finally{await t.close();}
});
