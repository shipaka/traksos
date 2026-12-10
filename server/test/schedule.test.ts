import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';
import { slot, endOfMoscowDay, type Schedule } from '../src/domain/schedule.ts';

// Распорядок мастера: выходные, часы выездов, «на телефоне», перерыв; конец рабочего дня снимает с линии.

let t: T;
let admin: { token: string; id: string };
let client: { token: string; id: string };
let master: { token: string; id: string };
const days = { mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false };

before(async () => {
  t = await setup(); // 2026-12-01, вторник, 12:00 МСК
  admin = await t.login('+79990000001');
  client = await t.login('+79991112233');
  master = await t.login('+79992223344', 'master');
  ok(await t.api('PUT', '/api/performer/profile', { kind: 'master', name: 'Иван', specialties: ['electric'], taxStatus: 'self_employed', inn: '780000000001' }, master.token));
  ok(await t.api('POST', `/api/admin/performers/${master.id}/verify`, { decision: 'approved' }, admin.token));
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, master.token));
});
after(() => t.close());

const invited = (orderId: string) => t.app.hub.log.some((l) => l.userId === master.id && l.event.orderId === orderId && ['auction', 'incoming_call'].includes(l.event.type));

test('слоты графика по московскому времени', () => {
  const s = { on: true, days, from: '09:00', to: '18:00', phoneTo: '20:00' };
  assert.equal(slot(s, new Date('2026-12-01T07:00:00Z')), 'work'); // вт 10:00
  assert.equal(slot(s, new Date('2026-12-01T15:30:00Z')), 'phone'); // вт 18:30
  assert.equal(slot(s, new Date('2026-12-01T18:00:00Z')), 'off'); // вт 21:00
  assert.equal(slot(s, new Date('2026-12-05T09:00:00Z')), 'off'); // суббота
  assert.equal(slot({ ...s, on: false }, new Date('2026-12-05T09:00:00Z')), 'work');
});

test('«на телефоне» — только консультации; вне графика заявки не приходят', async () => {
  // сейчас 12:00: выезды до 11:00, телефон до 13:00
  assert.equal((await t.api('PUT', '/api/performer/schedule', { on: true, days, from: '11:00', to: '09:00', phoneTo: '13:00' }, master.token)).body.error, 'bad_schedule');
  ok(await t.api('PUT', '/api/performer/schedule', { on: true, days, from: '09:00', to: '11:00', phoneTo: '13:00' }, master.token));
  const trip = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Не горит свет прицепа' }, client.token));
  assert.equal(invited(trip.order.id), false, 'выезд в часы «на телефоне» не приходит');
  const call = ok(await t.api('POST', '/api/orders', { service: 'consult', brand: 'DAF' }, client.token));
  assert.equal(invited(call.order.id), true, 'консультация приходит');
  ok(await t.api('POST', `/api/orders/${trip.order.id}/cancel`, { reason: 'тест' }, client.token));
  ok(await t.api('POST', `/api/orders/${call.order.id}/cancel`, { reason: 'тест' }, client.token));
});

test('конец рабочего дня снимает с линии; ручной выход вне графика — до конца дня', async () => {
  t.clock.advance(3600 + 60); // 13:01 — график кончился
  await t.app.orders.tick();
  let me = ok(await t.api('GET', '/api/performer/profile', undefined, master.token));
  assert.equal(me.line_status, 'offline');
  // сам вышел на линию — звонки снова идут, график не снимает
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, master.token));
  await t.app.orders.tick();
  me = ok(await t.api('GET', '/api/performer/profile', undefined, master.token));
  assert.equal(me.line_status, 'online');
  assert.ok(me.off_schedule_until);
  const same=ok(await t.api('PUT','/api/performer/schedule',{on:true,days,from:'09:00',to:'11:00',phoneTo:'13:00'},master.token));
  assert.equal(same.off_schedule_until,me.off_schedule_until,'unchanged schedule preserves manual online override');
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Не заводится, щёлкает' }, client.token));
  assert.equal(invited(o.order.id), true);
  ok(await t.api('POST', `/api/orders/${o.order.id}/cancel`, { reason: 'тест' }, client.token));
});

test('перерыв (обед): пауза не сбрасывает таймер, по таймеру — снова «Свободен»', async () => {
  const until = new Date(t.clock.now().getTime() + 30 * 60_000).toISOString();
  const read = () => t.api('GET', '/api/performer/profile', undefined, master.token).then(ok);
  const assertBreak = async (paused: boolean) => {
    const me = await read();
    assert.equal(me.line_status, 'busy');
    assert.equal(me.paused, paused);
    assert.ok(me.busy_until, 'timed break must keep its deadline');
    assert.equal(new Date(me.busy_until).toISOString(), until);
  };
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'busy', busyUntil: until }, master.token));
  await assertBreak(false);
  ok(await t.api('POST', '/api/performer/line', { paused: true }, master.token));
  await assertBreak(true);
  ok(await t.api('POST', '/api/performer/line', { paused: false }, master.token));
  await assertBreak(false);
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Нет света в кабине' }, client.token));
  assert.equal(invited(o.order.id), false);
  ok(await t.api('POST', `/api/orders/${o.order.id}/cancel`, { reason: 'тест' }, client.token));
  t.clock.advance(29 * 60);
  await t.app.orders.tick();
  await assertBreak(false);
  ok(await t.api('POST', '/api/performer/line', { paused: true }, master.token));
  await assertBreak(true);
  t.clock.advance(2 * 60);
  await t.app.orders.tick();
  const me = await read();
  assert.equal(me.line_status, 'online');
  assert.equal(me.busy_until, null);
  assert.equal(me.paused, true, 'expiring break must not remove a separate pause');
  const pausedOrder = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Учебная заявка на паузе' }, client.token));
  assert.equal(invited(pausedOrder.order.id), false);
  ok(await t.api('POST', `/api/orders/${pausedOrder.order.id}/cancel`, { reason: 'тест' }, client.token));
  ok(await t.api('POST', '/api/performer/line', { paused: false }, master.token));
  assert.equal((await read()).paused, false);
  const next = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Учебная заявка после перерыва' }, client.token));
  assert.equal(invited(next.order.id), true);
  ok(await t.api('POST', `/api/orders/${next.order.id}/cancel`, { reason: 'тест' }, client.token));
  // An explicit status change, unlike a pause-only update, cancels the deadline.
  const nextUntil = new Date(t.clock.now().getTime() + 15 * 60_000).toISOString();
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'busy', busyUntil: nextUntil }, master.token));
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'offline' }, master.token));
  assert.equal((await read()).busy_until, null);
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, master.token));
});

test('отпуск: заявки не приходят; наценки и «с собой» видны клиенту в отклике', async () => {
  ok(await t.api('PUT', '/api/performer/schedule', { on: false, days, from: '09:00', to: '18:00', phoneTo: '20:00' }, master.token));
  ok(await t.api('PUT', '/api/performer/extras', { vacation: true }, master.token));
  const a = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Не горит свет' }, client.token));
  assert.equal(invited(a.order.id), false, 'в отпуске не звоним');
  ok(await t.api('POST', `/api/orders/${a.order.id}/cancel`, { reason: 'тест' }, client.token));
  const p = ok(await t.api('PUT', '/api/performer/extras', { vacation: false, weekendPct: 20, waitRate: 90_000, stock: ['Розетка прицепа 15-конт.'], prepay: 'always' }, master.token));
  assert.equal(p.extras.weekendPct, 20);
  const b = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Не горит свет' }, client.token));
  assert.equal(invited(b.order.id), true);
  ok(await t.api('POST', `/api/orders/${b.order.id}/offers`, {}, master.token));
  const l = ok(await t.api('GET', `/api/orders/${b.order.id}/offers`, undefined, client.token));
  assert.deepEqual(l.offers[0].extras.stock, ['Розетка прицепа 15-конт.']);
  assert.equal(l.offers[0].extras.prepay, 'always');
  assert.equal((await t.api('PUT', '/api/performer/extras', { takes: ['чушь'] }, master.token)).status, 400);
  ok(await t.api('POST', `/api/orders/${b.order.id}/cancel`, { reason: 'тест' }, client.token));
});


test('malformed historical active schedules are unavailable without breaking other dispatch candidates',()=>{
  const now=new Date('2026-12-01T07:00:00Z');
  const good:Schedule={on:true,days,from:'09:00',to:'18:00',phoneTo:'20:00'};
  for(const corrupt of [
    {...good,days:null},{...good,from:null},{...good,to:'garbage'},
    {...good,from:'18:00',to:'09:00'},{...good,phoneTo:'08:00'},
    {...good,on:'false'},{...good,days:{...days,tue:'false'}},
  ])assert.equal(slot(corrupt as unknown as Schedule,now),'off');
  assert.equal(slot(good,now),'work');
  assert.equal(slot(good,new Date(NaN)),'off');
  assert.equal(slot({...good,phoneTo:undefined} as unknown as Schedule,new Date('2026-12-01T15:30:00Z')),'off');
  assert.equal(slot(good,new Date('2026-12-01T20:00:00Z'),new Date('2026-12-01T21:00:00Z')),'work');
});

test('manual availability expires exactly at Moscow midnight even at fractional seconds',()=>{
  const expiry=endOfMoscowDay(new Date('2026-12-01T20:59:59.987Z'));
  assert.equal(expiry.toISOString(),'2026-12-01T21:00:00.000Z');
  const schedule:Schedule={on:true,days,from:'09:00',to:'18:00',phoneTo:'20:00'};
  assert.equal(slot(schedule,new Date('2026-12-01T20:59:59.999Z'),expiry),'work');
  assert.equal(slot(schedule,expiry,expiry),'off');
});
