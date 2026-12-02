import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setup, ok, type T } from './helpers.ts';

// Uses the existing disposable PostgreSQL integration harness. Never run on production.
type Account = Awaited<ReturnType<T['login']>>;
let t: T;
let owner: Account, outsider: Account, master: Account, driver: Account, replacement: Account;
let orderId: string, fleetOrderId: string, vehicleId: string, documentId: string;
const description = 'synthetic-private-order-' + randomUUID();
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(20_000)]);

before(async () => {
  t = await setup();
  owner = await t.login('+79996661901');
  outsider = await t.login('+79996661902');
  master = await t.login('+79996661903', 'master');
  driver = await t.login('+79996661904');
  replacement = await t.login('+79996661905');
  orderId = ok(await t.api('POST', '/api/orders', {
    service: 'electric', zoneId: 'spb', description,
  }, owner.token)).order.id;
  vehicleId = ok(await t.api('POST', '/api/vehicles', {
    brand: 'DAF', model: 'XF', plate: 'а123км178',
  }, owner.token)).id;
  const fleet = ok(await t.api('GET', '/api/fleet', undefined, owner.token));
  const qr = fleet.cars.find((v: any) => v.id === vehicleId)?.qrCode ?? fleet.cars[0].qrCode;
  ok(await t.api('POST', '/api/qr/' + qr + '/join', {}, driver.token));
  fleetOrderId = ok(await t.api('POST', '/api/orders', {
    service: 'consult', vehicleId,
  }, driver.token)).order.id;
  ok(await t.api('PUT', '/api/performer/profile', {
    kind: 'master', name: 'Тестовый мастер', specialties: ['electric'],
  }, master.token));
  documentId = ok(await t.api('POST', '/api/performer/documents', {
    kind: 'passport', dataUrl: 'data:image/jpeg;base64,' + jpeg.toString('base64'),
  }, master.token)).id;
});
after(async () => { if (t) await t.close(); });

function denied(status: number, label: string) {
  assert.ok(status === 403 || status === 404, label + ': expected 403/404, got ' + status);
}
async function rawFile(id: string, token?: string) {
  return fetch(t.base + '/api/documents/' + id + '/file', {
    headers: token ? { authorization: 'Bearer ' + token } : {},
  });
}
const orderPaths = (id: string) => [
  '/api/orders/' + id,
  '/api/orders/' + id + '/messages',
  '/api/orders/' + id + '/payments',
  '/api/orders/' + id + '/photos',
];
async function assertNoOrder(token: string, id: string) {
  for (const path of orderPaths(id)) {
    const response = await t.api('GET', path, undefined, token);
    denied(response.status, path);
    assert.ok(!JSON.stringify(response.body).includes(description), path + ' leaked private description');
  }
  for (const scope of ['client', 'performer']) {
    const list = ok(await t.api('GET', '/api/orders?as=' + scope, undefined, token));
    assert.ok(Array.isArray(list), 'expected order array');
    assert.ok(!list.some((item: any) => item.id === id), 'foreign order in ' + scope + ' archive');
  }
}

test('direct order ID, private subresources and both archives reject unrelated client and unassigned master', async () => {
  assert.equal((await t.api('GET', '/api/orders/' + orderId, undefined, owner.token)).status, 200);
  const own = ok(await t.api('GET', '/api/orders?as=client', undefined, owner.token));
  assert.ok(own.some((item: any) => item.id === orderId));
  await assertNoOrder(outsider.token, orderId);
  await assertNoOrder(master.token, orderId);
});

test('anonymous requests cannot open private order subresources', async () => {
  for (const path of orderPaths(orderId)) {
    const response = await t.api('GET', path);
    assert.equal(response.status, 401, path);
  }
});

test('foreign cancellation and chat write are denied without changing the order', async () => {
  const snapshot = await t.db.one('select status,cancel_reason from orders where id=$1', [orderId]);
  assert.ok(snapshot);
  denied((await t.api('POST', '/api/orders/' + orderId + '/cancel', {
    reason: 'synthetic unauthorized cancellation',
  }, outsider.token)).status, 'foreign cancellation');
  denied((await t.api('POST', '/api/orders/' + orderId + '/messages', {
    body: 'synthetic unauthorized message',
  }, outsider.token)).status, 'foreign chat write');
  assert.deepEqual(await t.db.one('select status,cancel_reason from orders where id=$1', [orderId]), snapshot);
});

test('former fleet driver loses direct and archive access after real QR replacement', async () => {
  assert.equal((await t.api('GET', '/api/orders/' + fleetOrderId, undefined, driver.token)).status, 200);
  const fleet = ok(await t.api('GET', '/api/fleet', undefined, owner.token));
  const qr = fleet.cars.find((v: any) => v.id === vehicleId)?.qrCode ?? fleet.cars[0].qrCode;
  ok(await t.api('POST', '/api/qr/' + qr + '/join', {}, replacement.token));
  await assertNoOrder(driver.token, fleetOrderId);
  await assertNoOrder(replacement.token, fleetOrderId);
  assert.equal((await t.api('GET', '/api/orders/' + fleetOrderId, undefined, owner.token)).status, 200);
});

test('private document raw HTTP is readable by its owner only; staff audit not fabricated', async () => {
  const own = await rawFile(documentId, master.token);
  assert.equal(own.status, 200);
  assert.match(own.headers.get('content-type') ?? '', /^image\/jpeg/i);
  assert.deepEqual(Buffer.from(await own.arrayBuffer()), jpeg);
  const beforeAudit = await t.db.query("select id from audit_log where action='document.view' and target=$1", [documentId]);
  for (const actor of [owner, outsider, driver, replacement]) {
    const response = await rawFile(documentId, actor.token);
    denied(response.status, 'foreign document');
    assert.doesNotMatch(response.headers.get('content-type') ?? '', /^image\//i);
    assert.ok(!Buffer.from(await response.arrayBuffer()).includes(jpeg), 'private bytes in denial');
  }
  const guest = await rawFile(documentId);
  assert.equal(guest.status, 401);
  await guest.arrayBuffer();
  assert.deepEqual(await t.db.query("select id from audit_log where action='document.view' and target=$1", [documentId]), beforeAudit);
});

test('explicit logout invalidates old token for previously accessible order and archive', async () => {
  ok(await t.api('POST', '/api/auth/logout', {}, owner.token));
  for (const path of [...orderPaths(orderId), '/api/orders?as=client']) {
    assert.equal((await t.api('GET', path, undefined, owner.token)).status, 401, path);
  }
  const fresh = await t.login('+79996661901');
  assert.equal(fresh.id, owner.id);
  assert.equal((await t.api('GET', '/api/orders/' + orderId, undefined, fresh.token)).status, 200);
});
