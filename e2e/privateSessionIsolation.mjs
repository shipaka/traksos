// Standalone synthetic browser regressions. No live server, accounts or DB.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { transform } from 'esbuild';
import { chromium, devices } from 'playwright';

const origin = 'https://private-session.test';
const source = await readFile(new URL('../web/src/api.ts', import.meta.url), 'utf8');
const { code } = await transform(source, {
  loader: 'ts', format: 'esm', target: 'chrome69',
  define: { __API_URL__: '""' },
});
const browser = await chromium.launch();
const phone = devices['Pixel 7'];
let passed = 0;
async function scenario(name, fn) {
  const ctx = await browser.newContext({ ...phone, serviceWorkers: 'block' });
  try {
    // All network traffic is intercepted. Only synthetic origin and module allowed.
    await ctx.route('**/*', async route => {
      const url = route.request().url();
      if (url === origin + '/') return route.fulfill({
        contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>Isolation test</title>',
      });
      if (url === origin + '/api-module.js') return route.fulfill({
        contentType: 'text/javascript', body: code,
      });
      return route.abort();
    });
    const page = await ctx.newPage();
    await page.goto(origin + '/');
    await page.evaluate(async () => {
      window.transport = await import('/api-module.js');
      window.transport.setToken('synthetic-A');
    });
    await fn(page, ctx);
    passed++;
    console.log('PASS', name);
  } finally { await ctx.close(); }
}

try {
  await scenario('late JSON response cannot populate another session', async page => {
    const result = await page.evaluate(async () => {
      const a = window.transport;
      let release, sent;
      window.fetch = (_url, init) => {
        sent = { auth: init.headers.authorization, cache: init.cache };
        return new Promise(resolve => { release = resolve; });
      };
      const pending = a.get('/api/orders/private').then(
        () => 'unexpected-success', err => err.code);
      a.setToken('synthetic-B');
      release(new Response(JSON.stringify({ private: 'old-account-only' }), { status: 200 }));
      return { result: await pending, token: a.getToken(), sent };
    });
    assert.deepEqual(result, {
      result: 'session_changed', token: 'synthetic-B',
      sent: { auth: 'Bearer synthetic-A', cache: 'no-store' },
    });
  });

  await scenario('late 401 must not log out a newly signed-in account', async page => {
    const result = await page.evaluate(async () => {
      const a = window.transport;
      let release, expired = 0;
      window.addEventListener('traksos-auth-expired', () => expired++);
      window.fetch = () => new Promise(resolve => { release = resolve; });
      const pending = a.get('/api/me').then(() => 'unexpected-success', err => err.code);
      a.setToken('synthetic-B');
      release(new Response('{"error":"unauthorized"}', { status: 401 }));
      return { code: await pending, token: a.getToken(), expired, hash: location.hash };
    });
    assert.deepEqual(result, { code: 'session_changed', token: 'synthetic-B', expired: 0, hash: '' });
  });

  await scenario('private image body finishing after logout never creates an object URL', async page => {
    const result = await page.evaluate(async () => {
      const a = window.transport;
      let release, start;
      const reading = new Promise(resolve => { start = resolve; });
      let created = 0;
      const original = URL.createObjectURL;
      URL.createObjectURL = blob => { created++; return original(blob); };
      window.fetch = async () => ({
        ok: true, status: 200,
        blob: () => { start(); return new Promise(resolve => { release = resolve; }); },
      });
      const pending = a.authedImage('/api/documents/private/file').then(
        url => { URL.revokeObjectURL(url); return 'unexpected-success'; }, err => err.code);
      await reading;
      a.setToken(null);
      release(new Blob(['synthetic-private-image'], { type: 'image/jpeg' }));
      return { code: await pending, created, token: a.getToken() };
    });
    assert.deepEqual(result, { code: 'session_changed', created: 0, token: null });
  });

  await scenario('account switch clears old identity and draft keys', async page => {
    const state = await page.evaluate(() => {
      const local = ['traksos.offlineIdentity', 'traksos.savedOrderDraft.v1'];
      const session = ['traksos.pendingOrder', 'traksos.prefill'];
      for (const key of local) localStorage.setItem(key, 'synthetic-old-data');
      for (const key of session) sessionStorage.setItem(key, 'synthetic-old-data');
      window.transport.setToken('synthetic-B');
      return { local: local.map(k => localStorage.getItem(k)),
        session: session.map(k => sessionStorage.getItem(k)), token: localStorage.getItem('traksos.token') };
    });
    assert.deepEqual(state, { local: [null, null], session: [null, null], token: 'synthetic-B' });
  });

  await scenario('cross-tab logout clears in-memory bearer and old identity', async (page, ctx) => {
    await page.evaluate(() => {
      window.externalChanges = 0;
      window.addEventListener('traksos-auth-external-change', () => window.externalChanges++);
      localStorage.setItem('traksos.offlineIdentity', 'synthetic-old-data');
      sessionStorage.setItem('traksos.pendingOrder', 'synthetic-old-data');
    });
    const other = await ctx.newPage();
    await other.goto(origin + '/');
    await other.evaluate(() => localStorage.removeItem('traksos.token'));
    await page.waitForFunction(() => window.transport.getToken() === null, null, { timeout: 5000 });
    const result = await page.evaluate(() => ({
      events: window.externalChanges, identity: localStorage.getItem('traksos.offlineIdentity'),
      draft: sessionStorage.getItem('traksos.pendingOrder'),
    }));
    assert.deepEqual(result, { events: 1, identity: null, draft: null });
  });

  await scenario('current-session 401 clears token and offline identity', async page => {
    const result = await page.evaluate(async () => {
      localStorage.setItem('traksos.offlineIdentity', 'synthetic-old-data');
      let expired = 0;
      window.addEventListener('traksos-auth-expired', () => expired++);
      window.fetch = async () => new Response('{"error":"unauthorized"}', { status: 401 });
      const code = await window.transport.get('/api/me').then(
        () => 'unexpected-success', err => err.status);
      return { code, expired, token: window.transport.getToken(),
        identity: localStorage.getItem('traksos.offlineIdentity'), hash: location.hash };
    });
    assert.deepEqual(result, { code: 401, expired: 1, token: null, identity: null, hash: '#/login' });
  });

  await scenario('A to B to A rejects JSON and does not publish connection success', async page => {
    const result = await page.evaluate(async () => {
      const a = window.transport;
      let release, connections = 0;
      window.addEventListener('traksos-connection', () => connections++);
      window.fetch = () => new Promise(resolve => { release = resolve; });
      const pending = a.get('/api/orders/old').then(() => 'unexpected-success', err => err.code);
      a.setToken('synthetic-B');
      a.setToken('synthetic-A');
      release(new Response('{"private":"old"}', { status: 200 }));
      return { result: await pending, connections, token: a.getToken() };
    });
    assert.deepEqual(result, { result: 'session_changed', connections: 0, token: 'synthetic-A' });
  });

  await scenario('A to null to A rejects stale 401 without clearing restored token', async page => {
    const result = await page.evaluate(async () => {
      const a = window.transport;
      let release, expired = 0;
      window.addEventListener('traksos-auth-expired', () => expired++);
      window.fetch = () => new Promise(resolve => { release = resolve; });
      const pending = a.get('/api/me').then(() => 'unexpected-success', err => err.code);
      a.setToken(null);
      a.setToken('synthetic-A');
      release(new Response('{"error":"unauthorized"}', { status: 401 }));
      return { result: await pending, expired, token: a.getToken(), hash: location.hash };
    });
    assert.deepEqual(result, { result: 'session_changed', expired: 0, token: 'synthetic-A', hash: '' });
  });

  await scenario('A to B to A during image body cannot create stale object URL', async page => {
    const result = await page.evaluate(async () => {
      const a = window.transport;
      let release, start, created = 0;
      const reading = new Promise(resolve => { start = resolve; });
      const original = URL.createObjectURL;
      URL.createObjectURL = blob => { created++; return original(blob); };
      window.fetch = async () => ({
        ok: true, status: 200,
        blob: () => { start(); return new Promise(resolve => { release = resolve; }); },
      });
      const pending = a.authedImage('/api/documents/old/file').then(
        url => { URL.revokeObjectURL(url); return 'unexpected-success'; }, err => err.code);
      await reading;
      a.setToken('synthetic-B');
      a.setToken('synthetic-A');
      release(new Blob(['old'], { type: 'image/jpeg' }));
      return { result: await pending, created };
    });
    assert.deepEqual(result, { result: 'session_changed', created: 0 });
  });

  await scenario('A to null to A during order fingerprint never submits old draft', async page => {
    const result = await page.evaluate(async () => {
      const a = window.transport;
      let release, submitted = 0;
      Object.defineProperty(crypto.subtle, 'digest', {
        configurable: true, value: () => new Promise(resolve => { release = resolve; }),
      });
      window.fetch = async () => {
        submitted++;
        return new Response('{"order":{"id":"unexpected"}}', { status: 200 });
      };
      const pending = a.postOrder({ description: 'old synthetic draft' }).then(
        () => 'unexpected-success', err => err.code);
      a.setToken(null);
      a.setToken('synthetic-A');
      release(new Uint8Array(32).buffer);
      return { result: await pending, submitted, key: sessionStorage.getItem('traksos.pendingOrder') };
    });
    assert.deepEqual(result, { result: 'session_changed', submitted: 0, key: null });
  });

  await scenario('idempotent assignment of unchanged token does not interrupt current request', async page => {
    const result = await page.evaluate(async () => {
      const a = window.transport;
      let release;
      window.fetch = () => new Promise(resolve => { release = resolve; });
      const pending = a.get('/api/me');
      a.setToken('synthetic-A');
      release(new Response('{"id":"current"}', { status: 200 }));
      return await pending;
    });
    assert.deepEqual(result, { id: 'current' });
  });

} finally { await browser.close(); }

// Exercise the real service-worker template's fetch handler in an isolated VM.
// No real browser cache or production service-worker registration is involved.
const handlers = new Map();
const template = await readFile(new URL('../web/sw.template.js', import.meta.url), 'utf8');
const allowlist = ['/', '/index.html', '/app.js', '/vehicles/models/test.webp'];
const cached = new Map([['/app.js', new Response('static-shell')]]);
let puts = 0;
runInNewContext(template
  .replace('__CACHE_NAME__', JSON.stringify('tracksos-static-synthetic'))
  .replace('__STATIC_PATHS__', JSON.stringify(allowlist)), {
  self: { location: { origin }, addEventListener: (name, fn) => handlers.set(name, fn) },
  URL, Request, Response,
  fetch: async () => { throw new Error('synthetic offline'); },
  caches: { open: async () => ({
    match: async path => cached.get(path),
    put: async () => { puts++; },
  }) },
});
function dispatch(path, method = 'GET') {
  let response;
  handlers.get('fetch')({
    request: new Request(new URL(path, origin), { method }),
    respondWith: value => { response = value; },
  });
  return response;
}
for (const path of ['/api/orders/secret', '/api/documents/secret/file',
  '/api/orders/secret/payments', '/uploads/private.jpg', '/api/me/export',
  '/vehicles/models/unknown.webp', 'https://other.invalid/app.js']) {
  assert.equal(dispatch(path), undefined, 'private/non-allowlisted request intercepted: ' + path);
}
assert.equal(dispatch('/app.js', 'POST'), undefined);
assert.equal(await (await dispatch('/app.js')).text(), 'static-shell');
assert.equal((await dispatch('/index.html')).status, 503);
assert.equal(puts, 0);
passed++;
console.log('PASS static-only service-worker handler (VM)');
console.log('Synthetic isolation scenarios passed:', passed);
