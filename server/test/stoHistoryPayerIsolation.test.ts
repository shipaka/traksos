import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('workshop booking history is isolated by its original payer after vehicle reassignment', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const old = await t.login('+79996664201');
    const next = await t.login('+79996664202');
    const sto = await t.login('+79996664203', 'service');
    const unrelated = await t.login('+79996664204', 'service');
    const car = ok(await t.api('POST', '/api/vehicles', { brand: 'DAF', model: 'XF' }, old.token));
    const center = (await t.db.one<{ id: string }>(
      "insert into service_centers(owner_id,name,address) values ($1,'Fixture workshop','Fixture address') returning id", [sto.id]))!.id;
    const addOrder = async (payer: string, marker: string) =>
      (await t.db.one<{ id: string }>(`insert into orders(client_id,created_by,vehicle_id,service,status,problem,description,completed_at)
        values ($1,$1,$2,'electric','completed',$3,$3,now()) returning id`, [payer, car.id, marker]))!.id;
    const addBooking = async (payer: string, marker: string, status: 'new' | 'closed') =>
      (await t.db.one<{ id: string }>(`insert into service_bookings(center_id,client_id,created_by,vehicle_id,need,when_day,works,status,closed_at)
        values ($1,$2,$2,$3,'other',current_date,array[$4]::text[],$5,case when $5='closed' then now() else null end) returning id`,
        [center, payer, car.id, marker, status]))!.id;
    const oldOrder = await addOrder(old.id, 'prior-payer-order');
    const oldBooking = await addBooking(old.id, 'prior-payer-booking', 'closed');

    // Synthetic fixture only; no real transfer API or historical rewrites.
    await t.db.query('update vehicles set owner_id=$2 where id=$1', [car.id, next.id]);
    await addOrder(next.id, 'current-payer-order');
    await addBooking(next.id, 'current-payer-booking', 'closed');
    const currentBooking = await addBooking(next.id, 'current-booking-itself', 'new');

    const path = '/api/bookings/' + currentBooking;
    const current = ok(await t.api('GET', path, undefined, sto.token));
    const currentHistory = JSON.stringify(current.history);
    assert.equal(current.history.length, 2);
    assert.match(currentHistory, /current-payer-order/);
    assert.match(currentHistory, /current-payer-booking/);
    assert.doesNotMatch(currentHistory, /prior-payer|current-booking-itself/);
    const previous = ok(await t.api('GET', '/api/bookings/' + oldBooking, undefined, sto.token));
    assert.equal(previous.history.length, 1);
    assert.match(JSON.stringify(previous.history), /prior-payer-order/);
    assert.doesNotMatch(JSON.stringify(previous.history), /current-payer/);
    assert.deepEqual(ok(await t.api('GET', path, undefined, next.token)).history, []);
    assert.equal((await t.api('GET', path, undefined, unrelated.token)).status, 403);
    assert.equal((await t.db.one<{ client_id: string }>('select client_id from orders where id=$1', [oldOrder]))?.client_id, old.id);
    assert.equal((await t.db.one<{ client_id: string }>('select client_id from service_bookings where id=$1', [oldBooking]))?.client_id, old.id);
  } finally { await t.close(); }
});
