import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('performer GPS events stop reaching the historical driver after reassignment', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const owner = await t.login('+79996567901');
    const driver = await t.login('+79996567902', 'driver');
    const worker = await t.login('+79996567903', 'master');
    ok(await t.api('PUT', '/api/performer/profile', { kind: 'master', name: 'Иван', specialties: ['electric'], taxStatus: 'self_employed', inn: '780000000001' }, worker.token));
    const a = ok(await t.api('POST', '/api/vehicles', { brand: 'Scania', model: 'R', year: 2017, plate: 'А313АА178' }, owner.token));
    const b = ok(await t.api('POST', '/api/vehicles', { brand: 'Scania', model: 'R', year: 2018, plate: 'А314АА178' }, owner.token));
    const fleet = ok(await t.api('GET', '/api/fleet', undefined, owner.token));
    const qr = fleet.cars.find((v: any) => v.id === a.id)?.qrCode;
    assert.ok(qr);
    ok(await t.api('POST', '/api/qr/' + qr + '/join', {}, driver.token));
    const order = await t.db.one<{id: string}>(`
      insert into orders(client_id,created_by,performer_id,vehicle_id,service,zone_id,status,accepted_at)
      values($1,$2,$3,$4,'electric','spb','accepted',now() - interval '1 minute') returning id`,
      [owner.id, driver.id, worker.id, a.id]);
    assert.ok(order);
    const ownerEvents: any[] = [];
    const driverEvents: any[] = [];
    t.app.hub.add(owner.id, { readyState: 1, send: s => ownerEvents.push(JSON.parse(s)) });
    t.app.hub.add(driver.id, { readyState: 1, send: s => driverEvents.push(JSON.parse(s)) });
    const point = { lat: 59.93, lng: 30.31 };
    const gps = (events: any[]) => events.filter(e => e.type === 'performer_location' && e.orderId === order.id);
    assert.notEqual(ok(await t.api('POST', '/api/performer/location', point, worker.token)).accepted, false);
    assert.equal(gps(ownerEvents).length, 1);
    assert.equal(gps(driverEvents).length, 1);
    const first = gps(ownerEvents)[0];
    const stored = await t.db.one<{location_at: string}>('select location_at from performer_profiles where user_id=$1',[worker.id]);
    assert.ok(stored);
    assert.equal(first.performerId,worker.id);
    assert.equal(first.receivedAt,new Date(stored.location_at).toISOString());
    assert.equal(first.lat,point.lat);
    assert.equal(first.lng,point.lng);
    assert.deepEqual(gps(driverEvents)[0],first);
    const activeView = ok(await t.api('GET', '/api/orders/'+order.id,undefined,owner.token));
    assert.equal(Number(activeView.performer.lat),point.lat);
    assert.equal(Number(activeView.performer.lng),point.lng);
    ok(await t.api('POST', `/api/vehicles/${b.id}/driver`, { phone: '+79996567902' }, owner.token));
    assert.equal((await t.db.one<{owner_id: string}>('select owner_id from users where id=$1', [driver.id]))?.owner_id, owner.id);
    assert.notEqual(ok(await t.api('POST', '/api/performer/location', point, worker.token)).accepted, false);
    assert.equal(gps(ownerEvents).length, 2, 'owner still receives current GPS');
    assert.equal(gps(driverEvents).length, 1, 'historical driver with an open socket receives no further GPS');
    const second = gps(ownerEvents)[1];
    const currentAudience = await t.app.orders.gpsBroadcastRecipients(worker.id,new Date(second.receivedAt));
    assert.deepEqual(currentAudience.filter(x=>x.id===order.id).map(x=>[x.client_id,x.driver_id]),[[owner.id,null]]);
    const superseded = await t.app.orders.gpsBroadcastRecipients(worker.id,new Date(first.receivedAt));
    assert.equal(superseded.some(x=>x.id===order.id),false);
    // Reassignment must invalidate an old worker's previously accepted point,
    // even if the worker has another socket or an outstanding broadcast.
    const replacement=await t.login('+79996567904','master');
    ok(await t.api('PUT','/api/performer/profile',{
      kind:'master',name:'Новый мастер',specialties:['electric'],taxStatus:'self_employed',inn:'780000000002'
    },replacement.token));
    await t.db.query('update orders set performer_id=$2 where id=$1',[order.id,replacement.id]);
    assert.equal((await t.app.orders.gpsBroadcastRecipients(worker.id,new Date(second.receivedAt))).some(x=>x.id===order.id),false);
    const reassigned=ok(await t.api('GET','/api/orders/'+order.id,undefined,owner.token));
    assert.equal(reassigned.performer.id,replacement.id);
    assert.equal(reassigned.performer.lat,null);
    await t.db.query('update orders set performer_id=$2 where id=$1',[order.id,worker.id]);

    // Keep order history intact while denying the worker's later profile location.
    await t.db.query("update orders set status='completed' where id=$1",[order.id]);
    await t.api('POST','/api/performer/location',point,worker.token);
    assert.equal(gps(ownerEvents).length,2,'completed order must not receive new GPS');
    const history=ok(await t.api('GET','/api/orders/'+order.id,undefined,owner.token));
    assert.equal(history.performer.id,worker.id);
    assert.equal(history.performer.lat,null);
    assert.equal(history.performer.lng,null);
    assert.equal(history.performer.location_at,null);
    // A phone consultation is never a route. An older sample predating a new
    // assignment cannot be returned as the location for that assignment.
    const consult=await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,performer_id,vehicle_id,service,zone_id,status,accepted_at)
      values($1,$1,$2,$3,'consult','spb','accepted',now() - interval '1 minute') returning id`,
      [owner.id,worker.id,a.id]);
    assert.ok(consult);
    await t.api('POST','/api/performer/location',point,worker.token);
    assert.equal(ownerEvents.filter(e=>e.type==='performer_location'&&e.orderId===consult.id).length,0);
    const consultView=ok(await t.api('GET','/api/orders/'+consult.id,undefined,owner.token));
    assert.equal(consultView.performer.lat,null);
    assert.equal(consultView.performer.location_at,null);
    const next=await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,performer_id,vehicle_id,service,zone_id,status,accepted_at)
      values($1,$1,$2,$3,'electric','spb','accepted',now() + interval '1 minute') returning id`,
      [owner.id,worker.id,b.id]);
    assert.ok(next);
    const nextView=ok(await t.api('GET','/api/orders/'+next.id,undefined,owner.token));
    assert.equal(nextView.performer.lat,null,'pre-assignment sample must not be visible');
    await t.api('POST','/api/performer/location',point,worker.token);
    assert.equal(ownerEvents.filter(e=>e.type==='performer_location'&&e.orderId===next.id).length,0);

  } finally {
    await t.close();
  }
});
