import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';

// Мой парк: лимиты водителя, подтверждение владельцем, права, вход по QR-наклейке.

let t: T;
let owner: { token: string; id: string };
let driver: { token: string; id: string };
let vehicleId: string;
let qr: string;

before(async () => {
  t = await setup();
  owner = await t.login('+79991112233');
  vehicleId = ok(await t.api('POST', '/api/vehicles', { brand: 'DAF', model: 'XF', plate: 'а482км178' }, owner.token)).id;
  qr = ok(await t.api('GET', '/api/fleet', undefined, owner.token)).cars[0].qrCode;
});
after(() => t.close());

test('водитель входит по QR-наклейке; прежний теряет доступ; своя машина владельца — нельзя', async () => {
  const info = ok(await t.api('GET', `/api/qr/${qr}`));
  assert.equal(info.brand, 'DAF');
  assert.ok(!info.plate.includes('482'), 'госномер на публичной странице скрыт');
  assert.equal((await t.api('POST', `/api/qr/${qr}/join`, {}, owner.token)).status, 400);
  driver = await t.login('+79993334455');
  ok(await t.api('POST', `/api/qr/${qr}/join`, {}, driver.token));
  const f = ok(await t.api('GET', '/api/fleet', undefined, owner.token));
  assert.equal(f.cars[0].driver.id, driver.id);
  assert.match(f.cars[0].driver.phone, /\*\*\*/);
  const other = await t.login('+79993334466');
  ok(await t.api('POST', `/api/qr/${qr}/join`, {}, other.token));
  assert.equal(ok(await t.api('GET', '/api/vehicles', undefined, driver.token)).length, 0, 'прежний водитель машину больше не видит');
  ok(await t.api('POST', `/api/qr/${qr}/join`, {}, driver.token));
  const fresh = ok(await t.api('POST', `/api/fleet/vehicles/${vehicleId}/new-qr`, {}, owner.token));
  assert.notEqual(fresh.cars[0].qrCode, qr);
  assert.equal(fresh.cars[0].driver, null, 'новая наклейка — водителя снимаем');
  assert.equal((await t.api('GET', `/api/qr/${qr}`)).status, 404, 'старая наклейка не действует');
  qr = fresh.cars[0].qrCode;
  ok(await t.api('POST', `/api/qr/${qr}/join`, {}, driver.token));
});

test('лимит на заказ: дороже — ждёт владельца; подтвердил — ищем; отказал — отменено; SOS — всегда', async () => {
  ok(await t.api('PUT', '/api/fleet', { mode: 'limit', perOrder: 100_000 }, owner.token));
  const r = ok(await t.api('GET', '/api/fleet/rules', undefined, driver.token));
  assert.equal(r.perOrder, 100_000);
  const a = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', vehicleId, description: 'Не горит свет' }, driver.token)).order;
  assert.equal(a.status, 'awaiting_owner');
  assert.ok(!a.actions.includes('owner_approve'), 'driver must not be offered self-approval');
  assert.ok(ok(await t.api('GET', '/api/orders/' + a.id, undefined, owner.token)).actions.includes('owner_approve'));
  const f = ok(await t.api('GET', '/api/fleet', undefined, owner.token));
  assert.equal(f.pending.length, 1);
  assert.equal((await t.api('POST', `/api/orders/${a.id}/owner-decision`, { approve: true }, driver.token)).status, 404, 'водитель сам себе не подтверждает');
  assert.notEqual(ok(await t.api('POST', `/api/orders/${a.id}/owner-decision`, { approve: true }, owner.token)).status, 'awaiting_owner');
  ok(await t.api('POST', `/api/orders/${a.id}/cancel`, { reason: 'тест' }, driver.token));

  const b = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', vehicleId, description: 'Опять свет' }, driver.token)).order;
  const no = ok(await t.api('POST', `/api/orders/${b.id}/owner-decision`, { approve: false, reason: 'Дотяни до базы' }, owner.token));
  assert.equal(no.status, 'cancelled');
  assert.equal(no.cancelReason, 'Дотяни до базы');

  const sos = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', vehicleId, isSos: true, description: 'Встал на КАД' }, driver.token)).order;
  assert.notEqual(sos.status, 'awaiting_owner', 'SOS — без подтверждения');
  ok(await t.api('POST', `/api/orders/${sos.id}/cancel`, { reason: 'тест' }, driver.token));

  const c = ok(await t.api('POST', '/api/orders', { service: 'consult', vehicleId }, driver.token)).order;
  assert.notEqual(c.status, 'awaiting_owner', 'консультация дешевле лимита — сразу');
  ok(await t.api('POST', `/api/orders/${c.id}/cancel`, { reason: 'тест' }, driver.token));
});

test('«всё через меня» и запреты: эвакуатор и запись в сервис', async () => {
  ok(await t.api('PUT', '/api/fleet', { mode: 'approve', allow: { tow: false, service: false } }, owner.token));
  const c = ok(await t.api('POST', '/api/orders', { service: 'consult', vehicleId }, driver.token)).order;
  assert.equal(c.status, 'awaiting_owner');
  ok(await t.api('POST', `/api/orders/${c.id}/cancel`, { reason: 'тест' }, driver.token));
  assert.equal((await t.api('POST', '/api/orders', { service: 'tow', zoneId: 'spb', vehicleId, cargo: 'tractor' }, driver.token)).status, 403);
  const sosTow = ok(await t.api('POST', '/api/orders', { service: 'tow', zoneId: 'spb', vehicleId, cargo: 'tractor', isSos: true }, driver.token)).order;
  assert.notEqual(sosTow.status, 'awaiting_owner', 'SOS водителю доступен всегда');
  ok(await t.api('POST', `/api/orders/${sosTow.id}/cancel`, { reason: 'тест' }, driver.token));
  const fs = ok(await t.api('GET', '/api/fleet', undefined, owner.token));
  assert.equal(fs.settings.allow.tow, false);
  assert.equal(fs.settings.allow.repair, true);
  assert.equal((await t.api('GET', '/api/fleet', undefined, driver.token)).status, 400, 'парк видит только владелец');
});


test('independent fleet settings patches preserve other limits and accept kopecks',async()=>{
 const account=await t.login('+79993334477');
 await Promise.all([
   t.api('PUT','/api/fleet',{perOrder:150050},account.token).then(ok),
   t.api('PUT','/api/fleet',{perMonth:500000},account.token).then(ok),
 ]);
 const saved=ok(await t.api('GET','/api/fleet',undefined,account.token));
 assert.equal(saved.settings.perOrder,150050);
 assert.equal(saved.settings.perMonth,500000);
});

async function pendingOrder(paymentMethod: 'invoice' | 'online' = 'invoice', preferredPerformerId?: string): Promise<string> {
  ok(await t.api('PUT', '/api/fleet', { mode: 'approve' }, owner.token));
  await t.app.settings.set('payments', { invoice: true, online: true }, null);
  const { order } = ok(await t.api('POST', '/api/orders', {
    service: 'electric', zoneId: 'spb', vehicleId, paymentMethod, preferredPerformerId, description: 'Проверка согласования',
  }, driver.token));
  assert.equal(order.status, 'awaiting_owner');
  return order.id;
}

const decide = (id: string, approve: boolean) => t.api('POST', `/api/orders/${id}/owner-decision`,
  { approve, reason: 'Ремонт на базе' }, owner.token);
const decisionState = (id: string) => t.db.one(
  `select status, cancel_reason, dispatch_started_at,
    (select count(*)::int from order_events where order_id=o.id and type in ('owner_rejected','owner_approved')) as decisions,
    (select count(*)::int from chat_messages where order_id=o.id and body like 'Владелец отклонил заказ:%') as messages,
    (select count(*)::int from notifications where user_id=$2 and data->>'orderId'=o.id::text
      and title in ('Владелец подтвердил заказ','Владелец отклонил заказ')) as notices
    from orders o where id=$1`, [id, driver.id]);

test('approval and rejection roll back together with audit, rejection chat and driver inbox', async () => {
  for (const [table, approve] of [
    ['order_events', true], ['chat_messages', false], ['notifications', false], ['notifications', true],
  ] as const) {
    const id = await pendingOrder();
    const before = await decisionState(id);
    const sent = t.app.hub.log.length;
    await t.db.exec(`create function fixture_refuse_decision() returns trigger language plpgsql as $$
        begin raise exception 'injected decision write failure'; end $$;
      create trigger fixture_refuse_decision before insert on ${table}
        for each row execute function fixture_refuse_decision();`);
    try {
      assert.equal((await decide(id, approve)).status, 500);
      assert.deepEqual(await decisionState(id), before, 'the same order must be safe to retry');
      assert.equal(t.app.hub.log.length, sent, 'never broadcast an uncommitted decision');
    } finally {
      await t.db.exec(`drop trigger fixture_refuse_decision on ${table}; drop function fixture_refuse_decision();`);
    }
    const replies = await Promise.all([decide(id, approve), decide(id, approve)]);
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
    const saved = await decisionState(id);
    assert.equal(saved?.decisions, 1);
    assert.equal(saved?.notices, 1);
    assert.equal(saved?.messages, approve ? 0 : 1);
    if (approve) assert.ok(saved?.dispatch_started_at);
    else assert.equal(saved?.cancel_reason, 'Ремонт на базе');
  }
});

test('a failed live decision alert cannot block launch or undo the durable response', async () => {
  const id = await pendingOrder();
  const original = t.app.notifier.deliverStored;
  let failed = false;
  t.app.notifier.deliverStored = async function (ids, event, msg) {
    if (event.orderId === id && event.status === 'searching') {
      failed = true;
      throw new Error('injected live transport failure');
    }
    return original.call(this, ids, event, msg);
  };
  try {
    ok(await decide(id, true));
    assert.ok(failed);
    const saved = await decisionState(id);
    assert.equal(saved?.decisions, 1);
    assert.equal(saved?.notices, 1);
    assert.ok(await t.db.one(`select id from orders where id=$1 and
      (auction_until is not null or status='no_performer')`, [id]), 'search actually started');
  } finally {
    t.app.notifier.deliverStored = original;
  }
});

test('approval rechecks checkout, preserves the online hold gate and exposes interrupted invoice dispatch to SLA', async () => {
  const online = await pendingOrder('online');
  await t.app.settings.set('payments', { online: false }, null);
  assert.equal((await decide(online, true)).status, 403);
  assert.equal((await decisionState(online))?.status, 'awaiting_owner');
  await t.app.settings.set('payments', { online: true }, null);
  ok(await decide(online, true));
  assert.equal((await decisionState(online))?.dispatch_started_at, null);

  const favorite = await t.login('+79993334478', 'master');
  ok(await t.api('PUT', '/api/performer/profile', {
    kind: 'master', specialties: ['electric'], brands: { DAF: 'excellent' },
  }, favorite.token));
  await t.db.query("update performer_profiles set line_status='online', verification='approved' where user_id=$1", [favorite.id]);
  await t.db.query(`insert into orders(client_id,created_by,performer_id,service,zone_id,status,completed_at)
      values($1,$1,$2,'electric','spb','completed',$3)`, [owner.id, favorite.id, t.clock.now()]);
  const id = await pendingOrder('invoice', favorite.id);
  const original = t.app.orders.startDispatch;
  let failed = 0;
  t.app.orders.startDispatch = async () => { failed++; throw new Error('injected dispatch failure'); };
  try {
    assert.equal((await decide(id, true)).status, 500, 'launch errors must not be mistaken for delivery errors');
    t.clock.advance(16 * 60);
    await t.app.orderSla.tick();
    await t.app.orders.tick();
    assert.equal(failed, 2, 'one initial launch and one SLA attempt, with no immediate duplicate');
  } finally {
    t.app.orders.startDispatch = original;
  }
  assert.equal((await decide(id, true)).status, 409);
  const saved = await decisionState(id);
  assert.equal(saved?.status, 'searching');
  assert.equal(saved?.decisions, 1);
  assert.ok(saved?.dispatch_started_at);
  t.clock.advance(61);
  await Promise.all([t.app.orders.tick(), t.app.orders.tick(), t.app.orders.tick()]);
  assert.equal((await t.db.query(`select id from order_sla_incidents where order_id=$1 and stage='searching'`, [id])).length, 1);
  assert.equal((await t.db.query(`select id from order_events where order_id=$1 and type='owner_dispatch_retry'`, [id])).length, 2);
  await t.app.orderSla.tick();
  assert.deepEqual(await t.db.query('select performer_id,status from order_dispatch where order_id=$1', [id]),
    [{ performer_id: favorite.id, status: 'ringing' }], 'SLA restarts the normal first invitation before auction');
  assert.equal(t.app.hub.log.filter(x => x.userId === favorite.id && x.event.orderId === id &&
    x.event.type === 'incoming_call').length, 1);
  assert.equal(await t.db.one('select 1 from order_sla_incidents where order_id=$1', [online]), null);
  assert.equal((await decisionState(online))?.dispatch_started_at, null);
  assert.equal(await t.db.one('select 1 from order_dispatch where order_id=$1', [online]), null);
  assert.equal((await t.db.query("select id from payments where order_id=$1 and kind='call_out'", [online])).length, 1);
});

test('owner can reject a pending order after revocation without notifying its former driver', async () => {
  const id = await pendingOrder();
  ok(await t.api('POST', `/api/fleet/vehicles/${vehicleId}/new-qr`, {}, owner.token));
  const sent = t.app.hub.log.length;
  assert.equal(ok(await decide(id, false)).status, 'cancelled');
  const saved = await decisionState(id);
  assert.equal(saved?.notices, 0);
  assert.equal(saved?.messages, 1);
  assert.equal(t.app.hub.log.slice(sent).some(entry => entry.userId === driver.id), false);
  assert.equal((await t.api('GET', '/api/orders/' + id, undefined, driver.token)).status, 403);
});
