import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { randomUUID } from 'node:crypto';

test('opt-in HTTP handoff routes enforce separate consent, roles and scoped ETA', async () => {
  const t = await setup({towServiceHandoffEnabled:true});
  try {
    if (t.db.driver !== 'pg') return;
    const owner = await t.login('+79997804201');
    const tow = await t.login('+79997804202', 'tow');
    const base = await t.login('+79997804203', 'service');
    const other = await t.login('+79997804204');
    const admin = await t.login('+79990000001');
    const vehicle = ok(await t.api('POST', '/api/vehicles', {
      brand: 'Scania', model: 'R', year: 2014,
    }, owner.token));
    const order = ok(await t.api('POST', '/api/orders', {
      service: 'tow', zoneId: 'spb', regionId: 'spb', vehicleId: vehicle.id,
      address: 'Санкт-Петербург, Софийская улица, 60',
      destination: 'Санкт-Петербург, Московское шоссе, 20',
      description: 'Повреждение двигателя, требуется СТО',
      paymentMethod: 'cash', cargo: 'tractor',
    }, owner.token)).order;
    const center = ok(await t.api('PUT', '/api/base', {
      name: 'Тестовая СТО', address: 'Санкт-Петербург, Московское шоссе, 20',
      staff: { electric: 'own' }, accepts: ['quick', 'long'],
    }, base.token)).center;
    ok(await t.api('POST', '/api/admin/services/' + center.id + '/verify',
      { decision: 'approved' }, admin.token));
    await t.db.query("update orders set status='en_route',performer_id=$2,accepted_at=$3,en_route_at=$3 where id=$1",
      [order.id, tow.id, t.clock.now()]);
    const rec = ok(await t.api('POST', '/api/orders/' + order.id + '/continuations',
      { target: 'sto', summary: 'Эвакуируем грузовик, подготовьте место для приёмки' }, tow.token));
    ok(await t.api('POST', '/api/orders/' + order.id + '/continuations/' + rec.id + '/decision',
      { approve: true }, owner.token));
    const booking = ok(await t.api('POST', '/api/services/' + center.id + '/book', {
      vehicleId: vehicle.id, need: 'electric', day: '2026-12-02', arrival: 'tow',
      caseOrderId: order.id, recommendationId: rec.id,
    }, owner.token));
    ok(await t.api('POST', '/api/base/bookings/' + booking.id + '/respond', { action: 'accept' }, base.token));
    const path='/api/bookings/'+booking.id+'/tow-handoff/'+order.id;
    const get=(suffix:string,token:string)=>t.api('GET',path+suffix,undefined,token);
    const post=(suffix:string,body:unknown,token:string)=>t.api('POST',path+suffix,body,token);
    assert.equal((await get('/recipient',base.token)).status,403);
    assert.equal((await get('/consent',other.token)).status,403);
    assert.equal((await get('/consent',owner.token)).status,200);
    assert.equal((await get('/consent?extra=1',owner.token)).status,400);
    const preview=ok(await get('/consent',owner.token));
    assert.equal(preview.activeDecision,null);
    const grant={decisionId:randomUUID(),scopeHash:preview.scopeHash,explicitConsent:true};
    assert.equal((await post('/consent',{...grant,explicitConsent:false},owner.token)).status,400);
    assert.equal((await post('/consent',{...grant,actorId:owner.id},owner.token)).status,400);
    assert.equal((await post('/consent',grant,base.token)).status,403);
    ok(await post('/consent',grant,owner.token));
    assert.deepEqual(ok(await get('/consent',owner.token)).activeDecision,{id:grant.decisionId,matchesScope:true});
    assert.equal(ok(await get('/estimate',tow.token)).revision,0);
    const payload={requestId:randomUUID(),expectedRevision:0,
      estimatedArrivalAt:new Date(t.clock.now().getTime()+3600000).toISOString()};
    assert.equal((await post('/estimate',payload,base.token)).status,403);
    assert.equal(ok(await post('/estimate',payload,tow.token)).revision,1);
    assert.equal(ok(await post('/estimate',payload,tow.token)).revision,1);
    const received=ok(await get('/recipient',base.token));
    assert.equal(received.eta.guaranteed,false);
    assert.equal(received.receipt,null);
    assert.equal((await get('/recipient',owner.token)).status,403);
    await t.db.query("update users set admin_preview_until=now()+interval '1 day' where id=$1",[base.id]);
    assert.equal((await get('/recipient',base.token)).status,403);
    await t.db.query('update users set admin_preview_until=null where id=$1',[base.id]);
    const revoke='/api/tow-handoff/consent/'+grant.decisionId+'/revoke';
    assert.equal((await t.api('POST',revoke,{},other.token)).status,403);
    ok(await t.api('POST',revoke,{},owner.token));
    assert.equal((await get('/recipient',base.token)).status,403);
    assert.equal((await get('/estimate',tow.token)).status,403);
    assert.equal((await t.db.one<{status:string}>('select status from service_bookings where id=$1',[booking.id]))?.status,'expected');
  } finally {
    await t.close();
  }
});

test('handoff HTTP endpoints are absent by default',async()=>{
  const t=await setup();
  try {
    const owner=await t.login('+79997804221');
    const path='/api/bookings/'+randomUUID()+'/tow-handoff/'+randomUUID()+'/consent';
    assert.equal((await t.api('GET',path,undefined,owner.token)).status,404);
  } finally { await t.close(); }
});
