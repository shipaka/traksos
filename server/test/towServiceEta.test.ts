import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { randomUUID } from 'node:crypto';
import { TowServiceDisclosure } from '../src/services/towServiceDisclosure.ts';
import { TowServiceEta } from '../src/services/towServiceEta.ts';

test('tow ETA revisions are consent-scoped, replay-safe and never imply workshop receipt', async () => {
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
    const eta = new TowServiceEta(t.db,t.clock.now);
    const read = (actor = base.id) => eta.read(actor,booking.id,order.id);
    await assert.rejects(read(), /not_granted/);
    const preview = await consent.preview(owner.id,booking.id,order.id);
    const basis = randomUUID();
    await consent.grant(owner.id,booking.id,order.id,basis,preview.scopeHash,true);
    const update = (input: unknown, actor = tow.id) => eta.update(actor,booking.id,order.id,input);
    const p = {requestId:randomUUID(),expectedRevision:0,
      estimatedArrivalAt:new Date(t.clock.now().getTime()+3600000).toISOString()};
    assert.equal((await read()).eta,null);
    await assert.rejects(update(p,other.id),/scope_unavailable/);
    const [a,b] = await Promise.all([update(p),update(p)]);
    assert.deepEqual(a,b);
    assert.equal(a.revision,1);
    assert.equal((await read()).eta?.guaranteed,false);
    assert.equal((await read()).receipt,null);
    await assert.rejects(update({...p,estimatedArrivalAt:null}),/request_conflict/);
    await assert.rejects(update({...p,requestId:randomUUID()}),/stale_revision/);
    const withdrawal = {requestId:randomUUID(),expectedRevision:1,estimatedArrivalAt:null};
    assert.equal((await update(withdrawal)).revision,2);
    assert.equal((await read()).eta,null);
    const revision3 = {...p,requestId:randomUUID(),expectedRevision:2};
    await update(revision3);
    t.clock.advance(3601);
    assert.equal((await read()).eta?.elapsed,true);
    await t.db.query("update orders set status='awaiting_confirmation' where id=$1",[order.id]);
    const reported = await read();
    assert.equal(reported.eta,null);
    assert.equal(reported.receipt,null);
    await assert.rejects(update({...withdrawal,requestId:randomUUID(),expectedRevision:3}),/eta_closed/);
    ok(await t.api('POST','/api/base/bookings/'+booking.id+'/status',{status:'arrived'},base.token));
    assert.ok((await read()).receipt?.receivedAt);
    assert.equal((await read()).eta,null);
    const state = await t.db.one<{status:string}>('select status from service_bookings where id=$1',[booking.id]);
    assert.equal(state?.status,'arrived');
    await consent.revoke(owner.id,basis);
    await assert.rejects(read(),/not_granted/);
    const next = await consent.preview(owner.id,booking.id,order.id);
    await consent.grant(owner.id,booking.id,order.id,randomUUID(),next.scopeHash,true);
    assert.equal((await read()).revision,0,'new consent does not carry old estimates');
    const rows = await t.db.query<{revision:number}>('select revision from tow_service_eta_revisions where disclosure_id=$1 order by revision',[basis]);
    assert.deepEqual(rows.map(x=>x.revision),[1,2,3]);
  } finally {
    await t.close();
  }
});
