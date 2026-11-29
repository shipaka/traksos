import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { checkReleaseCandidate } from '../src/ops/checkReleaseCandidate.ts';

const sha = 'a'.repeat(40);
const valid = { ready: true, reason: 'ready', buildRevision: sha, sandbox: true };

async function fixture(handler: http.RequestListener, fn: (origin: string) => Promise<void>) {
  const server = http.createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await fn('http://127.0.0.1:' + (server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

test('candidate check requires correct route and exact sandbox revision', async () => {
  await fixture((req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/api/ready');
    assert.equal(req.headers.authorization, undefined);
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(valid));
  }, async origin => {
    assert.deepEqual(await checkReleaseCandidate(origin, sha), { ok: true, revision: sha });
    assert.deepEqual(await checkReleaseCandidate(origin, 'b'.repeat(40)), { ok: false, reason: 'wrong_revision' });
  });
});

test('production, not-ready and invalid or oversized responses fail closed', async () => {
  const cases = [
    { status: 200, type: 'application/json', body: JSON.stringify({ ...valid, sandbox: false }), reason: 'not_sandbox' },
    { status: 503, type: 'application/json', body: JSON.stringify(valid), reason: 'not_ready' },
    { status: 200, type: 'application/json', body: JSON.stringify({ ...valid, ready: false }), reason: 'not_ready' },
    { status: 200, type: 'text/html', body: JSON.stringify(valid), reason: 'invalid_response' },
    { status: 200, type: 'application/json', body: 'not JSON', reason: 'invalid_response' },
    { status: 200, type: 'application/json', body: ' '.repeat(5000) + JSON.stringify(valid), reason: 'invalid_response' },
  ];
  for (const c of cases) {
    await fixture((_req, res) => {
      res.writeHead(c.status, { 'content-type': c.type });
      res.end(c.body);
    }, async origin => {
      assert.deepEqual(await checkReleaseCandidate(origin, sha), { ok: false, reason: c.reason });
    });
  }
});

test('redirect is not followed and stalled body fails within timeout', async () => {
  let requests = 0;
  await fixture((_req, res) => {
    requests++;
    res.writeHead(302, { location: '/other' });
    res.end();
  }, async origin => {
    assert.deepEqual(await checkReleaseCandidate(origin, sha), { ok: false, reason: 'unavailable' });
    assert.equal(requests, 1);
  });
  await fixture((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.flushHeaders();
    res.write('{');
  }, async origin => {
    assert.deepEqual(await checkReleaseCandidate(origin, sha, 50), { ok: false, reason: 'unavailable' });
  });
});

test('only explicit high-port IPv4 loopback origin and full lowercase SHA accepted', async () => {
  for (const target of ['https://127.0.0.1:8080', 'http://localhost:8080', 'http://127.0.0.1:80',
    'http://127.0.0.1:65536', 'http://127.0.0.1:8080/path', 'http://127.0.0.1:8080@other.test'])
    assert.deepEqual(await checkReleaseCandidate(target, sha), { ok: false, reason: 'invalid_target' });
  assert.deepEqual(await checkReleaseCandidate('http://127.0.0.1:8080', 'unknown'), { ok: false, reason: 'invalid_revision' });
  assert.deepEqual(await checkReleaseCandidate('http://127.0.0.1:8080', sha, 0), { ok: false, reason: 'invalid_timeout' });
});
