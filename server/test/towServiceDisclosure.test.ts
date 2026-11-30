import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { randomUUID } from 'node:crypto';
import { TowServiceDisclosure, requireTowServiceDisclosure } from '../src/services/towServiceDisclosure.ts';

test('tow disclosure requires separate explicit consent, rejects changed destination and revocation', async () => {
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
    ok(await t.api('POST', '/api/base/bookings/' + booking.id + '/respond', { action: 'accept' }, base.token));
    const consent = new TowServiceDisclosure(t.db, t.clock.now);
    const read = (actor = base.id) => t.db.tx(q => requireTowServiceDisclosure(q, actor, booking.id, order.id));
    await assert.rejects(read(), /not_granted/);
    await assert.rejects(consent.preview(other.id, booking.id, order.id), /scope_unavailable/);
    const preview = await consent.preview(owner.id, booking.id, order.id);
    const id = randomUUID();
    await assert.rejects(consent.grant(owner.id, booking.id, order.id, id, preview.scopeHash, false as true));
    const grant = () => consent.grant(owner.id, booking.id, order.id, id, preview.scopeHash, true);
    assert.deepEqual(await Promise.all([grant(),grant()]), [{id,granted:true},{id,granted:true}]);
    assert.equal((await read()).basisId,id);
    await assert.rejects(read(other.id), /scope_unavailable/);
    await assert.rejects(consent.grant(owner.id, booking.id, order.id, randomUUID(), preview.scopeHash, true), /active_decision_exists/);
    await t.db.query("update service_centers set address='Другой адрес' where id=$1",[center.id]);
    await assert.rejects(read(), /destination_unconfirmed/);
    await t.db.query("update orders set destination='Другой адрес' where id=$1",[order.id]);
    await assert.rejects(read(), /not_granted/);
    await assert.rejects(grant(), /scope_changed/);
    await assert.rejects(consent.revoke(other.id,id), /decision_unavailable/);
    assert.deepEqual(await consent.revoke(owner.id,id),{id,revoked:true});
    await consent.revoke(owner.id,id);
    const next = await consent.preview(owner.id,booking.id,order.id);
    await assert.rejects(consent.grant(owner.id,booking.id,order.id,id,next.scopeHash,true), /decision_conflict/);
    const nextId=randomUUID();
    await consent.grant(owner.id,booking.id,order.id,nextId,next.scopeHash,true);
    assert.equal((await read()).basisId,nextId);
    const audit=await t.db.query<{action:string}>("select action from audit_log where target=$1 order by id",[id]);
    assert.deepEqual(audit.map(x=>x.action),['tow_service.disclosure_granted','tow_service.disclosure_revoked']);
  } finally {
    await t.close();
  }
});
