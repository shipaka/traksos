import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok, type T } from './helpers.ts';

type Account = { token: string; id: string };
let t: T;
let owner: Account, driver: Account, other: Account, master: Account, station: Account, second: Account;
let centerId: string, secondId: string, truckId: string;
const form = { need: 'electric', day: '2026-12-02', arrival: 'self' };

before(async () => {
  t = await setup();
  const admin = await t.login('+79990000001');
  owner = await t.login('+79998817601');
  driver = await t.login('+79998817602', 'driver');
  other = await t.login('+79998817603');
  master = await t.login('+79998817604', 'master');
  station = await t.login('+79998817605', 'service');
  second = await t.login('+79998817606', 'service');
  async function register(user: Account) {
    const { center } = ok(await t.api('PUT', '/api/base', {
      name: 'Учебная рембаза', address: 'Санкт-Петербург, тестовый адрес', staff: { electric: 'own' },
    }, user.token));
    ok(await t.api('POST', '/api/admin/services/' + center.id + '/verify', { decision: 'approved' }, admin.token));
    return center.id;
  }
  centerId = await register(station);
  secondId = await register(second);
  truckId = ok(await t.api('POST', '/api/vehicles', { brand:'DAF', model:'XF', year:2018, plate:'А176ТТ178' }, owner.token)).id;
  const fleet = ok(await t.api('GET', '/api/fleet', undefined, owner.token));
  ok(await t.api('POST', '/api/qr/' + fleet.cars[0].qrCode + '/join', {}, driver.token));
});
after(() => t.close());

async function visit(data: object = {}, customer = owner) {
  const { order } = ok(await t.api('POST', '/api/orders', { service:'electric', ...data }, customer.token));
  await t.db.query("update orders set status='arrived',performer_id=$2,arrived_at=$3 where id=$1",
    [order.id, master.id, t.clock.now()]);
  return order;
}
async function referral(order: {id:string}) {
  ok(await t.api('POST', '/api/orders/' + order.id + '/recommend-service', { centerId }, master.token));
  return { ...form, fromOrderId: order.id };
}
async function attempt(key: string, body?: object, account = owner, center = centerId) {
  const response = await fetch(t.base + '/api/services/' + center + (body ? '/book-attempt' : '/book-receipt'), {
    method: body ? 'POST' : 'GET',
    headers: { authorization:'Bearer ' + account.token, 'content-type':'application/json', 'idempotency-key':key },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status:response.status, body:await response.json() };
}

test('Адресная рекомендация сохраняет технику из ручной заявки и одну запись при повторе', async () => {
  const center = ok(await t.api('GET', '/api/services/' + centerId, undefined, owner.token));
  assert.equal(center.bookingAttemptVersion, 1);
  assert.equal(center.linkedBookingAttemptVersion, 1);
  const snapshot = { brand:'DAF', model:'XF', year:2018 };
  const order = await visit(snapshot);
  const body = await referral(order);
  const key = randomUUID();
  assert.equal((await attempt(key, body, other)).status, 403);
  assert.equal((await attempt(key, body, owner, secondId)).status, 403);
  assert.equal((await attempt(key, { ...body, vehicleId:truckId })).body.error, 'different_vehicle');
  assert.equal((await attempt(key, { ...body, garageTrailerId:randomUUID() })).body.error, 'different_trailer');
  assert.equal(ok(await attempt(key)).booking, null);
  const copies = await Promise.all(Array.from({ length:5 }, () => attempt(key, body)));
  const booking = ok(copies[0]);
  assert.ok(copies.every(r => ok(r).id === booking.id));
  assert.equal(booking.caseRootId, order.id);
  assert.equal(booking.fromOrderId, order.id);
  assert.equal(booking.handoff, null);
  assert.equal(booking.vehicleId, null);
  assert.deepEqual(booking.vehicle, snapshot);
  assert.equal(ok(await attempt(key)).booking.id, booking.id);
  assert.equal(ok(await attempt(key, undefined, other)).booking, null);
  assert.equal(ok(await attempt(key, undefined, owner, secondId)).booking, null);
  assert.equal((await attempt(key, { ...body, fromOrderId:randomUUID() })).body.error, 'booking_attempt_changed');
  assert.equal((await attempt(key, form)).body.error, 'booking_attempt_changed');
  assert.equal((await attempt(randomUUID(), body)).body.error, 'continuation_exists');
  assert.equal((await t.api('POST', '/api/services/' + centerId + '/book', body, owner.token)).status, 409);
  assert.equal((await t.db.query("select id from notifications where user_id=$1 and data->>'bookingId'=$2",
    [station.id, booking.id])).length, 1);
  assert.equal((await t.db.query("select source_id from case_stage_index where root_order_id=$1 and source_kind='booking'",
    [order.id])).length, 1);
  ok(await t.api('POST', '/api/orders/' + order.id + '/cancel', { reason:'Отмена вызова мастера' }, owner.token));
  assert.equal(ok(await attempt(key, body)).id, booking.id, 'после потери ответа возвращается сохранённая запись');
  assert.equal((await attempt(randomUUID(), body)).body.error, 'stage_not_ready');
});

test('Одобренное заключение доступно только выбранной СТО, в очереди и карточке одинаковые безопасные данные', async () => {
  const order = await visit({ vehicleId:truckId });
  const path = '/api/orders/' + order.id + '/continuations';
  const advice = ok(await t.api('POST', path, {
    target:'sto', summary:'Проверить генератор А176ТТ178 WDB12345678901234 test@example.org +7 999 123 45 67',
  }, master.token));
  const body = { ...form, caseOrderId:order.id, recommendationId:advice.id };
  assert.equal((await attempt(randomUUID(), body)).status, 403);
  ok(await t.api('POST', path + '/' + advice.id + '/decision', { approve:true }, owner.token));
  assert.equal((await attempt(randomUUID(), body, driver)).status, 403);
  assert.equal((await attempt(randomUUID(), { ...body, caseOrderId:(await visit()).id })).status, 403);
  const keys = [randomUUID(), randomUUID()];
  const race = await Promise.all(keys.map(key => attempt(key, body)));
  assert.deepEqual(race.map(r => r.status).sort(), [200,409]);
  const win = race.findIndex(r => r.status === 200);
  const booking = ok(race[win]);
  assert.equal(ok(await attempt(keys[win], body)).id, booking.id);
  assert.equal((await attempt(keys[win], { ...body, recommendationId:randomUUID() })).body.error, 'booking_attempt_changed');
  assert.equal(booking.vehicleId, truckId);
  assert.equal(booking.fromOrder, false);
  assert.equal(booking.caseRootId, order.id);
  assert.equal(booking.handoff.sourceNumber, order.number);
  assert.match(booking.handoff.summary, /Проверить генератор/);
  assert.doesNotMatch(booking.handoff.summary, /А176|WDB|example|999/);
  const queue = async (user: Account) => ok(await t.api('GET', '/api/base', undefined, user.token))
    .groups.requests.find((item:any) => item.id === booking.id);
  const detail = () => t.api('GET', '/api/bookings/' + booking.id, undefined, station.token);
  const technicalNote = {summary:booking.handoff.summary};
  assert.deepEqual((await queue(station)).handoff, technicalNote);
  assert.deepEqual(ok(await detail()).handoff, technicalNote);
  assert.equal(await queue(second), undefined);
  assert.equal((await t.api('GET', '/api/bookings/' + booking.id, undefined, second.token)).status, 403);
  assert.equal(ok(await t.api('GET', path, undefined, owner.token))[0].next_booking_id, booking.id);
  // A stale association must not reveal text to the workshop, even on a previously valid booking.
  await t.db.query("update order_continuation_recommendations set status='declined' where id=$1", [advice.id]);
  assert.equal((await queue(station)).handoff, null);
  assert.equal(ok(await detail()).handoff, null);
});

test('Незакрытая запись старого формата блокирует дубль на соседнем этапе обращения', async () => {
  const root = await visit();
  await referral(root);
  const child = await visit();
  await t.db.query('update orders set case_root_id=$1 where id=$2', [root.id,child.id]);
  const body = await referral(child);
  const legacy = await t.db.one(`insert into service_bookings(center_id,client_id,created_by,from_order_id,need,when_day)
    values ($1,$2,$2,$3,'electric',$4) returning id`, [centerId,owner.id,root.id,form.day]);
  assert.equal((await attempt(randomUUID(), body)).body.error, 'continuation_exists');
  ok(await t.api('POST', '/api/bookings/' + legacy!.id + '/cancel', {}, owner.token));
  const booking = ok(await attempt(randomUUID(), body));
  assert.equal(booking.caseRootId, root.id);
  assert.equal(booking.fromOrderId, child.id);
});

test('Водитель не может записать отцепленный прицеп или получить результат после отзыва машины', async () => {
  const trailer = ok(await t.api('POST', '/api/me/mini-trailers',
    { brand:'Krone', model:'SD', year:2016, plate:'АА176178' }, owner.token));
  const couple = async (truckId: string | null, revision: number) => ok(await t.api('POST',
    '/api/me/mini-trailers/' + trailer.id + '/coupling', { truckId, revision }, owner.token)).revision;
  const attached = await couple(truckId, trailer.revision);
  const order = await visit({ vehicleId:truckId, garageTrailerId:trailer.id }, driver);
  const body = { ...await referral(order), vehicleId:truckId };
  const key = randomUUID();
  const detached = await couple(null, attached);
  assert.equal((await attempt(key, body, driver)).status, 403);
  await couple(truckId, detached);
  const booking = ok(await attempt(key, body, driver));
  assert.equal(booking.garageTrailerId, trailer.id);
  assert.equal(booking.trailer.plate, trailer.plate);
  ok(await t.api('POST', '/api/fleet/vehicles/' + truckId + '/new-qr', {}, owner.token));
  assert.equal((await attempt(key, undefined, driver)).status, 403);
  assert.equal((await attempt(key, body, driver)).status, 403);
  assert.equal((await attempt(randomUUID(), body, driver)).status, 403);
  assert.equal((await t.api('GET', '/api/bookings/' + booking.id, undefined, owner.token)).status, 200);
});

test('Параллельная отмена заказа до записи в СТО исключает создание по устаревшему статусу', async () => {
  const source = await visit();
  const body = await referral(source);
  const key = randomUUID();
  let pending!: ReturnType<typeof attempt>;
  await t.db.tx(async q => {
    await q.query("update orders set status='cancelled' where id=$1", [source.id]);
    pending = attempt(key, body);
    // Wait until the request reaches the held row. Committing here releases
    // the booking transaction, which must see the cancelled source.
    const deadline = Date.now() + 10_000;
    while (!await q.one(`select 1 from pg_locks where not granted
      and pg_backend_pid()=any(pg_blocking_pids(pid)) limit 1`)) {
      assert.ok(Date.now() < deadline, 'запись должна дождаться решения по исходной заявке');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  });
  const result = await pending;
  assert.equal(result.status, 409);
  assert.equal(result.body.error, 'stage_not_ready');
  assert.equal(ok(await attempt(key)).booking, null);
});

test('Запись и входящее СТО атомарны, сбой доставки после сохранения не создаёт дубликат', async () => {
  const source = await visit();
  const body = await referral(source);
  const key = randomUUID();
  await t.db.exec(`create function reject_booking_inbox() returns trigger language plpgsql as $$
    begin if new.kind='booking' then raise exception 'test inbox outage'; end if; return new; end $$;
    create trigger reject_booking_inbox before insert on notifications
    for each row execute function reject_booking_inbox();`);
  try {
    assert.equal((await attempt(key, body)).status, 500);
    assert.equal(ok(await attempt(key)).booking, null);
    assert.equal((await t.db.query('select id from service_bookings where from_order_id=$1', [source.id])).length, 0);
  } finally {
    await t.db.exec('drop trigger reject_booking_inbox on notifications; drop function reject_booking_inbox()');
  }
  const send = t.app.hub.send;
  let deliveries = 0;
  t.app.hub.send = () => { deliveries++; throw new Error('test websocket outage'); };
  try {
    const booking = ok(await attempt(key, body));
    assert.equal(ok(await attempt(key, body)).id, booking.id);
    assert.equal(deliveries, 1);
    assert.equal((await t.db.query("select id from notifications where user_id=$1 and data->>'bookingId'=$2",
      [station.id, booking.id])).length, 1);
  } finally { t.app.hub.send = send; }
});
