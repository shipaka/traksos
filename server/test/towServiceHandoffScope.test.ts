import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { resolveTowServiceHandoffScope } from '../src/services/towServiceHandoffScope.ts';

test('tow handoff scope uses the accepted canonical booking, live actors and exact approved source', async () => {
  const t = await setup();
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
    const resolve = (actor = base.id, source = order.id) =>
      t.db.tx(q => resolveTowServiceHandoffScope(q, actor, booking.id, source));
    assert.equal(await resolve(), null, 'new booking not confirmed');
    ok(await t.api('POST', '/api/base/bookings/' + booking.id + '/respond', { action: 'accept' }, base.token));
    assert.deepEqual(await resolve(), {
      caseId: order.id, towOrderId: order.id, serviceBookingId: booking.id, vehicleId: vehicle.id,
      centerId: center.id, recipientId: base.id, payerId: owner.id, towPerformerId: tow.id,
      recommendationId: rec.id,
    });
    for (const actor of [owner.id, other.id, tow.id, admin.id]) assert.equal(await resolve(actor), null);
    assert.equal(await resolve(base.id, booking.id), null);
    await t.db.query("update service_centers set verification='pending' where id=$1", [center.id]);
    assert.equal(await resolve(), null);
    await t.db.query("update service_centers set verification='approved' where id=$1", [center.id]);
    await t.db.query("update users set delete_requested_at=now() where id=$1", [base.id]);
    assert.equal(await resolve(), null);
    await t.db.query("update users set delete_requested_at=null where id=$1", [base.id]);
    await t.db.query("update orders set performer_id=$2 where id=$1", [order.id, other.id]);
    assert.equal(await resolve(), null, 'stale recommendation author');
    await t.db.query("update orders set performer_id=$2 where id=$1", [order.id, tow.id]);
    await t.db.query("update vehicles set owner_id=$2 where id=$1", [vehicle.id, other.id]);
    assert.equal(await resolve(), null, 'vehicle ownership changed');
    await t.db.query("update vehicles set owner_id=$2 where id=$1", [vehicle.id, owner.id]);
    assert.ok(await resolve());
    await t.db.query("update service_bookings set status='cancelled' where id=$1", [booking.id]);
    assert.equal(await resolve(), null);
  } finally {
    await t.close();
  }
});
