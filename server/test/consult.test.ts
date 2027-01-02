import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';

// Консультация по телефону — как в демо: 700 ₽, без выезда и зон; мастер оставляет подсказку;
// клиент подтверждает «Вопрос решён» или вызывает выезд — подсказка переходит, скидка на выезд.

let t: T;
let admin: { token: string; id: string };
let client: { token: string; id: string };
let master: { token: string; id: string };

before(async () => {
  t = await setup();
  admin = await t.login('+79990000001');
  client = await t.login('+79991112233');
  master = await t.login('+79992223344', 'master');
  ok(await t.api('PUT', '/api/performer/profile', {
    kind: 'master', name: 'Иван', specialties: ['electric'], brands: {}, taxStatus: 'self_employed', inn: '780000000001',
    car: { brand: 'Lada Largus', color: 'белый', plate: 'А123ВС78' },
  }, master.token));
  ok(await t.api('POST', `/api/admin/performers/${master.id}/verify`, { decision: 'approved' }, admin.token));
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, master.token));
});
after(() => t.close());

async function takeConsult() {
  const c = ok(await t.api('POST', '/api/orders', { service: 'consult', description: 'Стартер щёлкает, приборка гаснет', brand: 'Scania', zoneId: 'ust', night: true }, client.token));
  const o = c.order;
  assert.equal(o.estimate.callOut, 70_000, 'консультация — 700 ₽, зона и ночь не влияют');
  assert.equal(o.estimate.hour, null);
  assert.equal(o.address, null);
  assert.equal(o.limits.floor, o.limits.ceil, 'по консультации не торгуются');
  // своя цена не принимается
  assert.equal((await t.api('POST', `/api/orders/${o.id}/offers`, { price: 90_000 }, master.token)).body.error, 'price_out_of_corridor');
  ok(await t.api('POST', `/api/orders/${o.id}/offers`, {}, master.token));
  const list = ok(await t.api('GET', `/api/orders/${o.id}/offers`, undefined, client.token));
  ok(await t.api('POST', `/api/orders/${o.id}/offers/${list.offers[0].id}/choose`, {}, client.token));
  return o.id as string;
}

test('консультация: подсказка обязательна, «Вопрос решён» — 700 ₽ без сбора', async () => {
  const id = await takeConsult();
  // выезд и работа к консультации не относятся
  assert.equal((await t.api('POST', `/api/orders/${id}/step`, { action: 'depart' }, master.token)).status >= 400, true);
  assert.equal((await t.api('POST', `/api/orders/${id}/consult-finish`, { hints: [], confidence: 'likely' }, master.token)).status, 400);
  const f = ok(await t.api('POST', `/api/orders/${id}/consult-finish`, { hints: ['Масса', 'Стартер'], confidence: 'likely', note: 'проседает напряжение' }, master.token));
  assert.equal(f.status, 'awaiting_confirmation');
  assert.deepEqual(f.consultHint.hints, ['Масса', 'Стартер']);
  assert.equal(f.money.total, 70_000);
  const pendingChat = ok(await t.api('GET', `/api/orders/${id}/messages`, undefined, client.token));
  assert.ok(pendingChat.quickReplies.includes('Есть вопрос по сумме'));
  assert.ok(!pendingChat.quickReplies.includes('Какой код ошибки?'), 'a finished consultation must not suggest a fresh diagnosis');
  const done = ok(await t.api('POST', `/api/orders/${id}/confirm`, { total: 70_000 }, client.token));
  assert.equal(done.status, 'completed');
  assert.deepEqual(ok(await t.api('GET', `/api/orders/${id}/messages`, undefined, client.token)).quickReplies, []);
  assert.equal((await t.api('POST', `/api/orders/${id}/messages`, { body: 'После завершения' }, master.token)).body.error, 'chat_closed');
});

test('консультация → выезд: подсказка у мастера, скидка 200 ₽ один раз', async () => {
  const id = await takeConsult();
  const read = async (token: string) => ok(await t.api('GET', `/api/orders/${id}`, undefined, token));
  assert.equal((await read(client.token)).consultDiscountAvailable, 0);
  ok(await t.api('POST', `/api/orders/${id}/consult-finish`, { hints: ['Проводка'], confidence: 'sure' }, master.token));
  assert.equal((await read(client.token)).consultDiscountAvailable, 20_000);
  assert.equal((await read(master.token)).consultDiscountAvailable, null);
  const truck = ok(await t.api('POST', '/api/vehicles', { brand: 'Scania', model: 'R', year: 2019, plate: 'А410АА178' }, client.token));
  for (const change of [{ brand: 'Volvo' }, { vehicleId: truck.id }]) {
    const wrong = await t.api('POST', '/api/orders', { service: 'electric', fromConsult: id, ...change }, client.token);
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error, 'different_vehicle');
  }
  assert.equal((await read(client.token)).followUps.length, 0);
  assert.equal((await read(client.token)).consultDiscountAvailable, 20_000);
  const v = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', fromConsult: id, description: 'После консультации' }, client.token));
  assert.equal(v.order.money.discount, 20_000);
  assert.equal(v.order.vehicleId, null, 'ручное описание не привязывается к машине из гаража');
  assert.equal(v.order.consultDiscountAvailable, null);
  assert.equal((await read(client.token)).consultDiscountAvailable, 0);
  assert.equal(v.order.discountReason, 'Скидка после консультации');
  assert.deepEqual(v.order.consultFrom.hint.hints, ['Проводка']);
  assert.equal(v.order.brand, 'Scania', 'марка переходит из консультации');
  // повторно та же консультация скидку не даёт
  const again = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', fromConsult: id }, client.token));
  assert.equal(again.order.money.discount, 0);
  // в консультации видны выезды, вызванные после неё
  const c = ok(await t.api('GET', `/api/orders/${id}`, undefined, client.token));
  assert.equal(c.followUps.length, 2);
  // чужую консультацию не подставить
  const stranger = await t.login('+79994445566');
  assert.equal((await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', fromConsult: id }, stranger.token)).body.error, 'forbidden');
});

test('выезд доступен после принятия консультации, отменённый или несогласованный источник не создаёт заказ', async () => {
  const id = await takeConsult();
  const visit = { service: 'electric', fromConsult: id };
  const accepted = ok(await t.api('POST', '/api/orders', visit, client.token)).order;
  assert.equal(accepted.consultOf, id);
  assert.equal(accepted.money.discount, 0);
  assert.equal((await t.api('POST', '/api/orders', { ...visit, service: 'consult' }, client.token)).body.error, 'bad_consult');
  ok(await t.api('POST', `/api/orders/${id}/cancel`, { reason: 'Вместо разговора нужен выезд' }, client.token));
  const pending = ok(await t.api('POST', '/api/orders', { service: 'consult' }, client.token)).order;
  for (const status of ['cancelled', 'searching', 'awaiting_owner']) {
    if (status === 'awaiting_owner') await t.db.query("update orders set status='awaiting_owner' where id=$1", [pending.id]);
    const fromConsult = status === 'cancelled' ? id : pending.id;
    const res = await t.api('POST', '/api/orders', { ...visit, fromConsult }, client.token);
    assert.equal(res.status, 409);
    assert.equal(res.body.error, 'stage_not_ready');
  }
  assert.equal((await t.db.query('select id from orders where consult_of=$1', [id])).length, 1);
  assert.equal((await t.db.query('select id from orders where consult_of=$1', [pending.id])).length, 0);
  const independent = ok(await t.api('POST', '/api/orders', { service: 'electric' }, client.token)).order;
  assert.equal(independent.consultOf, null);
});

test('выезд наследует тягач и прицеп, проверяет сцепку и назначение водителя до записи', async () => {
  const owner = await t.login('+79996660201');
  const driver = await t.login('+79996660202', 'driver');
  const vehicle = { brand: 'Scania', model: 'R', year: 2019 };
  const truck = ok(await t.api('POST', '/api/vehicles', { ...vehicle, plate: 'А411АА178' }, owner.token));
  const other = ok(await t.api('POST', '/api/vehicles', { ...vehicle, plate: 'А412АА178' }, owner.token));
  const trailer = ok(await t.api('POST', '/api/me/mini-trailers', { brand: 'Krone', model: 'SD', year: 2017, plate: 'АА111178' }, owner.token));
  const path = `/api/me/mini-trailers/${trailer.id}`;
  const linked = ok(await t.api('POST', path + '/coupling', { truckId: truck.id, revision: trailer.revision }, owner.token));
  const fleet = ok(await t.api('GET', '/api/fleet', undefined, owner.token));
  const qr = fleet.cars.find((v: any) => v.id === truck.id).qrCode;
  ok(await t.api('POST', `/api/qr/${qr}/join`, {}, driver.token));
  const { order } = ok(await t.api('POST', '/api/orders', {
    service: 'consult', vehicleId: truck.id, garageTrailerId: trailer.id,
  }, driver.token));
  await t.db.query("update orders set status='completed', performer_id=$2, completed_at=$3 where id=$1",
    [order.id, master.id, t.clock.now()]);
  const visit = { service: 'electric', fromConsult: order.id };
  for (const change of [{ vehicleId: other.id }, { model: 'S' }, { year: 2020 }]) {
    const wrong = await t.api('POST', '/api/orders', { ...visit, ...change }, owner.token);
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error, 'different_vehicle');
  }
  const wrong = await t.api('POST', '/api/orders', { ...visit, garageTrailerId: other.id }, driver.token);
  assert.equal(wrong.body.error, 'different_trailer');
  const before = ok(await t.api('GET', `/api/orders/${order.id}`, undefined, driver.token));
  assert.equal(before.followUps.length, 0);
  assert.equal(before.consultDiscountAvailable, 20_000);
  const follow = ok(await t.api('POST', '/api/orders', { ...visit, brand: 'scania' }, driver.token)).order;
  assert.equal(follow.vehicleId, truck.id);
  assert.equal(follow.garageTrailerId, trailer.id);
  assert.equal(follow.trailer.plate, trailer.plate);
  assert.deepEqual({ brand: follow.brand, model: follow.model, year: follow.year }, vehicle);
  assert.equal(follow.money.discount, 20_000);
  const detached = ok(await t.api('POST', path + '/coupling', { truckId: null, revision: linked.revision }, owner.token));
  assert.equal((await t.api('POST', '/api/orders', visit, driver.token)).status, 403);
  ok(await t.api('POST', `/api/fleet/vehicles/${truck.id}/new-qr`, {}, owner.token));
  assert.equal((await t.api('POST', '/api/orders', visit, driver.token)).status, 403);
  ok(await t.api('POST', path + '/archive', { archived: true, revision: detached.revision }, owner.token));
  assert.equal((await t.api('POST', '/api/orders', visit, owner.token)).status, 403);
  assert.equal((await t.db.query('select id from orders where consult_of=$1', [order.id])).length, 1);
});

test('параллельные выезды используют одну скидку, повторы сохраняют номер, отмена и срок проверяются заново', async () => {
  const id = await takeConsult();
  ok(await t.api('POST', `/api/orders/${id}/consult-finish`, { hints: ['Масса'], confidence: 'sure' }, master.token));
  ok(await t.api('POST', `/api/orders/${id}/confirm`, { total: 70_000 }, client.token));
  const visit = { service: 'electric', regionId: 'spb', zoneId: 'spb', address: 'Санкт-Петербург, тестовая стоянка', fromConsult: id };
  const send = async (key: string, data = visit) => {
    const r = await fetch(t.base + '/api/orders', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${client.token}`, 'idempotency-key': key },
      body: JSON.stringify(data),
    });
    return { status: r.status, body: await r.json() };
  };
  const keys = ['consult-repeat-one', 'consult-repeat-two', 'consult-repeat-three'];
  const responses = await Promise.all([...keys, ...keys].map(key => send(key)));
  const orders = responses.map(r => ok(r).order);
  assert.equal(new Set(orders.map(o => o.id)).size, keys.length);
  keys.forEach((_, i) => assert.equal(orders[i].id, orders[i + keys.length].id));
  const rows = await t.db.query('select id, discount_amount, create_request_key from orders where consult_of=$1', [id]);
  assert.equal(rows.length, keys.length);
  assert.deepEqual(rows.map(o => o.discount_amount).sort(), [0, 0, 20_000]);
  const discounted = rows.find(o => o.discount_amount > 0)!;
  const changed = await send(discounted.create_request_key, { ...visit, address: 'Санкт-Петербург, другой адрес' });
  assert.equal(changed.status, 409);
  assert.equal(changed.body.error, 'idempotency_conflict');
  const available = async () => ok(await t.api('GET', `/api/orders/${id}`, undefined, client.token)).consultDiscountAvailable;
  assert.equal(await available(), 0);
  ok(await t.api('POST', `/api/orders/${discounted.id}/cancel`, { reason: 'Повторный вызов' }, client.token));
  assert.equal(ok(await send(discounted.create_request_key)).order.id, discounted.id);
  const { backHours } = (await t.app.settings.get('pricing')).consult;
  const now = t.clock.now();
  try {
    t.clock.advance(backHours * 3600);
    assert.equal(await available(), 20_000);
    t.clock.advance(1);
    assert.equal(await available(), 0);
    assert.equal(ok(await send('consult-expired')).order.money.discount, 0);
  } finally { t.clock.set(now.toISOString()); }
});

test('консультация не закрывается без согласия клиента даже через сутки', async () => {
  const id = await takeConsult();
  ok(await t.api('POST', `/api/orders/${id}/consult-finish`, { hints: ['АКБ'], confidence: 'guess' }, master.token));
  t.clock.advance(25 * 3600);
  await t.app.orders.tick();
  const waiting = ok(await t.api('GET', `/api/orders/${id}`, undefined, client.token));
  assert.equal(waiting.status, 'awaiting_confirmation');
  const o = ok(await t.api('POST', `/api/orders/${id}/confirm`, {}, client.token));
  assert.equal(o.status, 'completed');
});

test('история машины: все обращения, подсказка и комментарий мастера; удаление машины заявки не ломает', async () => {
  const v = ok(await t.api('POST', '/api/vehicles', { brand: 'DAF', model: 'XF', year: 2016, plate: 'а482км178' }, client.token));
  const c = ok(await t.api('POST', '/api/orders', { service: 'consult', vehicleId: v.id }, client.token));
  assert.equal(c.order.model, 'XF');
  assert.equal(c.order.year, 2016);
  ok(await t.api('POST', `/api/orders/${c.order.id}/offers`, {}, master.token));
  const list = ok(await t.api('GET', `/api/orders/${c.order.id}/offers`, undefined, client.token));
  ok(await t.api('POST', `/api/orders/${c.order.id}/offers/${list.offers[0].id}/choose`, {}, client.token));
  ok(await t.api('POST', `/api/orders/${c.order.id}/consult-finish`, { hints: ['Масса'], confidence: 'sure' }, master.token));
  ok(await t.api('POST', `/api/orders/${c.order.id}/confirm`, { total: 70_000 }, client.token));
  const h = ok(await t.api('GET', `/api/vehicles/${v.id}/history`, undefined, client.token));
  assert.equal(h.summary.total, 1);
  assert.equal(h.summary.spent, 70_000);
  assert.deepEqual(h.items[0].consult_hint.hints, ['Масса']);
  const stranger = await t.login('+79995557788');
  assert.equal((await t.api('GET', `/api/vehicles/${v.id}/history`, undefined, stranger.token)).status, 404);
  ok(await t.api('DELETE', `/api/vehicles/${v.id}`, undefined, client.token));
  assert.equal(ok(await t.api('GET', `/api/orders/${c.order.id}`, undefined, client.token)).status, 'completed');
});

test('кабинет исполнителя: до трёх машин, операции, вопрос по операции виден поддержке', async () => {
  const cars = [{ brand: 'Lada Largus', plate: 'А123ВС78' }, { brand: 'Ford Transit', plate: 'В456ОР78' }];
  const p = ok(await t.api('PUT', '/api/performer/profile', { kind: 'master', cars, car: cars[1] }, master.token));
  assert.equal(p.car.plate, 'В456ОР78');
  assert.equal(p.cars.length, 2);
  assert.equal((await t.api('PUT', '/api/performer/profile', { kind: 'master', cars: [...cars, cars[0], cars[1]] }, master.token)).status, 400);
  assert.equal((await t.api('PUT', '/api/performer/profile', { kind: 'master', cars, car: { brand: 'X', plate: 'Х000ХХ00' } }, master.token)).body.error, 'bad_car');
  ok(await t.api('POST', `/api/admin/performers/${master.id}/adjust`, { amount: 50_000, reason: 'Бонус за ночные выезды' }, admin.token));
  const ledger = ok(await t.api('GET', '/api/performer/ledger', undefined, master.token));
  const bonus = ledger.find((e: any) => e.kind === 'adjustment');
  assert.ok(bonus, 'корректировка видна исполнителю');
  const th = ok(await t.api('POST', '/api/support', { topic: 'Вопрос по операции', text: 'За что начислили?', ledgerEntryId: bonus.id }, master.token));
  assert.equal(th.entry.id, bonus.id);
  const staff = ok(await t.api('GET', `/api/support/${th.id}`, undefined, admin.token));
  assert.equal(staff.entry.amount, 50_000);
  // чужую операцию не спросить
  assert.equal((await t.api('POST', '/api/support', { topic: 'Вопрос', text: 'А это?', ledgerEntryId: bonus.id }, client.token)).status, 404);
  const again = ok(await t.api('GET', '/api/performer/ledger', undefined, master.token));
  assert.equal(again.find((e: any) => e.id === bonus.id).ticket_id, th.id);
});
