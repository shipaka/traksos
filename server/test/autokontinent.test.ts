import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createAutokontinentReader } from '../src/services/autokontinent.ts';
import { registerAutokontinentRoutes } from '../src/http/autokontinentRoutes.ts';
import { Router, type Ctx } from '../src/http/router.ts';

const prefix = '/api/admin/shop/supplier/autokontinent';
const credential = 'Basic ' + Buffer.from('mock-user:mock-secret').toString('base64');
const candidates = [
  { part_id: '12301', part_code: 'M7333001', brand_name: 'Brand A', part_descr: 'Розетка', raw: 'not-exposed' },
  { part_id: 12302, part_code: 'M7333001', brand_name: 'Brand B', part_descr: null },
];
const quote = {
  part_id: '12301', warehouse_id: 55, warehouse_name: 'Test warehouse', price: '12.30',
  quantity: '>10', currency_name: 'РУБ', package: 2, unit: 'шт', dt_delivery: '2026-12-22 12:00:01',
  private_debug: 'not-exposed',
};

async function fixture(t: { after: (fn: () => Promise<void>) => unknown }, respond?: (url: URL) => Response) {
  const dir = await mkdtemp(join(tmpdir(), 'ak-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'authorization.header');
  await writeFile(file, 'Authorization: ' + credential + '\n', { mode: 0o600 });
  const calls: URL[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.autokontinent.ru');
    assert.equal(init?.method, 'GET');
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('authorization'), credential);
    assert.ok(init?.signal);
    calls.push(url);
    return respond?.(url) ?? Response.json(url.pathname.includes('/part.') ? candidates : [quote]);
  };
  return { dir, file, calls, fetcher, reader: createAutokontinentReader(file, fetcher) };
}

function context(role: string, query = '', params = {}): Ctx {
  return { user: { roles: [role] }, query: new URLSearchParams(query), params } as unknown as Ctx;
}

test('disabled by default; only two GET routes; no storefront or mutation route', () => {
  const router = new Router();
  registerAutokontinentRoutes(router);
  assert.equal(router.match('GET', prefix + '/parts'), null);
  registerAutokontinentRoutes(router, createAutokontinentReader());
  assert.deepEqual(router.match('GET', prefix + '/parts')?.route.auth, ['admin']);
  assert.deepEqual(router.match('GET', prefix + '/parts/12301/offers')?.route.auth, ['admin']);
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) assert.equal(router.match(method, prefix + '/parts'), null);
  assert.equal(router.match('GET', '/api/shop/supplier/autokontinent/parts'), null);
});

test('same article returns both cards; explicit selected id returns warehouse offers', async t => {
  const { reader, calls } = await fixture(t);
  const router = new Router();
  registerAutokontinentRoutes(router, reader);
  const result = await router.match('GET', prefix + '/parts')!.route.handler(context('admin', 'article=M7333001'));
  assert.deepEqual(result, { candidates: [
    { partId: '12301', article: 'M7333001', brand: 'Brand A', description: 'Розетка' },
    { partId: '12302', article: 'M7333001', brand: 'Brand B', description: null },
  ] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].searchParams.get('part_code'), 'M7333001');
  const offers = await router.match('GET', prefix + '/parts/12301/offers')!.route.handler(context('admin', '', { partId: '12301' }));
  assert.deepEqual(offers, { partId: '12301', offers: [{
    partId: '12301', warehouseId: '55', warehouse: 'Test warehouse', supplierPrice: '12.30', currency: 'РУБ',
    quantity: '>10', packageSize: '2', unit: 'шт', supplierDeliveryAt: '2026-12-22 12:00:01',
  }] });
  assert.equal(calls[1].searchParams.get('part_id'), '12301');
  assert.equal(calls[1].searchParams.get('show_cross'), 'false');
});

test('non-admin and invalid inputs never fetch upstream', async t => {
  const { reader, calls } = await fixture(t);
  const router = new Router();
  registerAutokontinentRoutes(router, reader);
  const search = router.match('GET', prefix + '/parts')!.route.handler;
  const offers = router.match('GET', prefix + '/parts/12301/offers')!.route.handler;
  await assert.rejects(async () => search(context('client', 'article=M7333001')), { status: 403 });
  await assert.rejects(async () => offers(context('client', '', { partId: '12301' })), { status: 403 });
  await assert.rejects(async () => search(context('admin', 'article=%3Fbad')), { status: 400 });
  await assert.rejects(async () => offers(context('admin', '', { partId: '../basket/order' })), { status: 400 });
  assert.equal(calls.length, 0);
});

test('no file, permissive permissions and symlinks fail without network', async t => {
  const { dir, file, calls, fetcher } = await fixture(t);
  await assert.rejects(createAutokontinentReader(undefined, fetcher).search('AB12'), { code: 'not_configured' });
  await chmod(file, 0o644);
  await assert.rejects(createAutokontinentReader(file, fetcher).search('AB12'), { code: 'not_configured' });
  await chmod(file, 0o600);
  const link = join(dir, 'link');
  await symlink(file, link);
  await assert.rejects(createAutokontinentReader(link, fetcher).search('AB12'), { code: 'not_configured' });
  assert.equal(calls.length, 0);
});

test('401 does not leak upstream details; legitimate [] differs from wrong id, malformed or oversized payload', async t => {
  const { file } = await fixture(t);
  const stub = (response: () => Response) => createAutokontinentReader(file, async () => response());
  const empty = stub(() => Response.json([]));
  assert.deepEqual(await empty.offers('12301'), []);
  await assert.rejects(stub(() => Response.json([{ ...quote, part_id: '12302' }])).offers('12301'), { code: 'bad_response' });
  await assert.rejects(stub(() => Response.json({})).offers('12301'), { code: 'bad_response' });
  await assert.rejects(stub(() => new Response(' '.repeat(524289))).search('ABC7'), { code: 'bad_response' });
  const router = new Router();
  registerAutokontinentRoutes(router, stub(() => new Response('mock-secret upstream body', { status: 401 })));
  await assert.rejects(async () => router.match('GET', prefix + '/parts')!.route.handler(context('admin', 'article=ABC7')),
    { status: 502, code: 'autokontinent_authentication', message: 'Автоконтинент не подтвердил авторизацию' });
});
