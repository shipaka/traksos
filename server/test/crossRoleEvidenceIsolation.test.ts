import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setup, ok, type T } from './helpers.ts';

// Disposable PostgreSQL only. Direct SQL here prepares synthetic fixtures;
// it is not a production reassignment or payment workflow.
type Account = Awaited<ReturnType<T['login']>>;
let t: T;
let a: Account, b: Account, master: Account, successor: Account, admin: Account;
let aOrder: string, bOrder: string, photoId: string, documentId: string, paymentId: string;
const marker = 'private-order-' + randomUUID();
const checkout = 'https://checkout.invalid/' + randomUUID();
const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(4200)]);
const document = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(20_000)]);
const dataUrl = (bytes: Buffer) => 'data:image/jpeg;base64,' + bytes.toString('base64');
const photoPath = (orderId: string, id: string) => '/api/orders/' + orderId + '/photos/' + id + '/file';
const paymentsPath = () => '/api/orders/' + aOrder + '/payments';
async function raw(path: string, token: string) {
  return fetch(t.base + path, { headers: { authorization: 'Bearer ' + token } });
}
async function denyFile(path: string, token: string, secret: Buffer) {
  const res = await raw(path, token);
  assert.ok([403, 404].includes(res.status), path + ': ' + res.status);
  assert.doesNotMatch(res.headers.get('content-type') ?? '', /^image\//i);
  assert.ok(!Buffer.from(await res.arrayBuffer()).includes(secret));
}
before(async () => {
  t = await setup();
  a = await t.login('+79996662001');
  b = await t.login('+79996662002');
  master = await t.login('+79996662003', 'master');
  successor = await t.login('+79996662004', 'master');
  admin = await t.login('+79990000001');
  aOrder = ok(await t.api('POST', '/api/orders', {
    service: 'electric', zoneId: 'spb', description: marker,
  }, a.token)).order.id;
  bOrder = ok(await t.api('POST', '/api/orders', {
    service: 'electric', zoneId: 'spb', description: 'other synthetic order',
  }, b.token)).order.id;
  await t.db.query("update orders set performer_id=$2,status='accepted',accepted_at=$3 where id=$1",
    [aOrder, master.id, t.clock.now()]);
  photoId = ok(await t.api('POST', '/api/orders/' + aOrder + '/photos', {
    dataUrl: dataUrl(photo),
  }, master.token)).id;
  ok(await t.api('PUT', '/api/performer/profile', {
    kind: 'master', name: 'Тестовый мастер', specialties: ['electric'],
  }, master.token));
  documentId = ok(await t.api('POST', '/api/performer/documents', {
    kind: 'passport', dataUrl: dataUrl(document),
  }, master.token)).id;
  // Canonical table with an inert synthetic checkout URL, not a provider request.
  const row = await t.db.one<{id: string}>(`insert into payments
    (order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key,confirmation_url)
    values ($1,'work','invoice',10000,500,10500,'pending','invoice',$2,$3)
    returning id`, [aOrder, aOrder + ':synthetic-isolation', checkout]);
  assert.ok(row);
  paymentId = row.id;
});
after(async () => { if (t) await t.close(); });

test('raw photo belongs to exact order, even when caller owns the substituted order', async () => {
  const authorized = await raw(photoPath(aOrder, photoId), a.token);
  assert.equal(authorized.status, 200);
  assert.deepEqual(Buffer.from(await authorized.arrayBuffer()), photo);
  await denyFile(photoPath(aOrder, photoId), b.token, photo);
  await denyFile(photoPath(bOrder, photoId), b.token, photo);
  await denyFile(photoPath(aOrder, randomUUID()), a.token, photo);
});

test('nonempty payment evidence is restricted to payer/staff, not assigned performer', async () => {
  for (const actor of [a, admin]) {
    const rows = ok(await t.api('GET', paymentsPath(), undefined, actor.token));
    assert.ok(Array.isArray(rows));
    const payment = rows.find((p: any) => p.id === paymentId);
    assert.ok(payment, 'positive control must find actual payment');
    assert.equal(Number(payment.total), 10500);
    assert.equal(payment.confirmation_url, checkout);
  }
  for (const actor of [b, master, successor]) {
    const res = await t.api('GET', paymentsPath(), undefined, actor.token);
    assert.ok([403, 404].includes(res.status), 'payment denied');
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes(paymentId) && !body.includes(checkout));
  }
});

test('staff document download is explicitly audited; unrelated master cannot read it', async () => {
  const audit = () => t.db.query("select actor_id from audit_log where action='document.view' and target=$1", [documentId]);
  const prior = await audit();
  await denyFile('/api/documents/' + documentId + '/file', successor.token, document);
  assert.deepEqual(await audit(), prior);
  const authorized = await raw('/api/documents/' + documentId + '/file', admin.token);
  assert.equal(authorized.status, 200);
  assert.deepEqual(Buffer.from(await authorized.arrayBuffer()), document);
  const later = await audit();
  assert.equal(later.length, prior.length + 1);
  assert.equal(later.filter((row: any) => row.actor_id === admin.id).length,
    prior.filter((row: any) => row.actor_id === admin.id).length + 1);
});

test('account export ignores injected foreign account ID and excludes unrelated order data', async () => {
  const positive = ok(await t.api('GET', '/api/me/export', undefined, a.token));
  assert.equal(positive.account.id, a.id);
  assert.ok(positive.orders.some((row: any) => row.description === marker));
  const result = ok(await t.api('GET', '/api/me/export?userId=' + a.id, undefined, b.token));
  assert.equal(result.account.id, b.id);
  assert.ok(!JSON.stringify(result).includes(marker));
  assert.ok(!JSON.stringify(result).includes(checkout));
});

test('after synthetic reassignment former performer loses exact photo and order access', async () => {
  const path = photoPath(aOrder, photoId);
  const old = await raw(path, master.token);
  assert.equal(old.status, 200);
  assert.deepEqual(Buffer.from(await old.arrayBuffer()), photo);
  // Simulate the committed final assignment, not the dispatch lifecycle.
  await t.db.query('update orders set performer_id=$2 where id=$1', [aOrder, successor.id]);
  await denyFile(path, master.token, photo);
  const denied = await t.api('GET', '/api/orders/' + aOrder, undefined, master.token);
  assert.ok([403, 404].includes(denied.status));
  const current = await raw(path, successor.token);
  assert.equal(current.status, 200);
  assert.deepEqual(Buffer.from(await current.arrayBuffer()), photo);
});

test('real admin role change invalidates all prior sessions for protected reads', async () => {
  const second = await t.login('+79996662004');
  const path = photoPath(aOrder, photoId);
  for (const actor of [successor, second]) {
    const response = await raw(path, actor.token);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  }
  ok(await t.api('POST', '/api/admin/users/' + successor.id + '/roles', {
    roles: ['client'],
  }, admin.token));
  for (const actor of [successor, second]) {
    const response = await raw(path, actor.token);
    assert.equal(response.status, 401);
    await response.arrayBuffer();
  }
});
