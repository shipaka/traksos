import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { ShutdownWork } from '../src/http/shutdownWork.ts';

function barrier() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

test('drain closes admission and waits for all accepted work', async () => {
  const tracker = new ShutdownWork();
  const a = barrier(), b = barrier();
  const first = tracker.run(() => a.wait);
  const second = tracker.run(() => b.wait);
  assert.equal(tracker.pending, 2);
  const draining = tracker.drain(1000);
  assert.equal(tracker.isAccepting, false);
  assert.equal(tracker.run(() => assert.fail('late task executed')), null);
  a.release();
  await first;
  assert.equal(tracker.pending, 1);
  b.release();
  await second;
  assert.deepEqual(await draining, { drained: true, pending: 0 });
});

test('deadline reports unfinished work, never claims success', async () => {
  const tracker = new ShutdownWork();
  const gate = barrier();
  const pending = tracker.run(() => gate.wait);
  try {
    assert.deepEqual(await tracker.drain(0), { drained: false, pending: 1 });
    assert.equal(tracker.isAccepting, false);
  } finally {
    gate.release();
    await pending;
  }
  assert.deepEqual(await tracker.drain(0), { drained: true, pending: 0 });
});

test('sync throws and async rejections release tracking without swallowing failure', async () => {
  const tracker = new ShutdownWork();
  const a = tracker.run(() => { throw new Error('sync'); });
  const b = tracker.run(async () => { throw new Error('async'); });
  assert.ok(a && b);
  await Promise.all([assert.rejects(a, /sync/), assert.rejects(b, /async/)]);
  assert.deepEqual(await tracker.drain(1000), { drained: true, pending: 0 });
});

test('invalid drain deadline does not close admission', async () => {
  const tracker = new ShutdownWork();
  await assert.rejects(tracker.drain(-1), RangeError);
  await assert.rejects(tracker.drain(Infinity), RangeError);
  assert.equal(tracker.isAccepting, true);
  assert.deepEqual(await tracker.drain(0), { drained: true, pending: 0 });
});

test('accepted HTTP request completes, later request is refused, background work also drains', async () => {
  const tracker = new ShutdownWork();
  const entered = barrier(), httpGate = barrier(), workerGate = barrier();
  const server = http.createServer((_req, res) => {
    const task = tracker.run(async () => {
      entered.release();
      await httpGate.wait;
      res.end('committed');
    });
    if (!task) {
      res.writeHead(503, { 'connection': 'close', 'retry-after': '1' });
      res.end('unavailable');
      return;
    }
    void task.catch(() => res.destroy());
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const worker = tracker.run(() => workerGate.wait);
  const accepted = fetch(url);
  try {
    await entered.wait;
    const draining = tracker.drain(5000);
    const refused = await fetch(url);
    assert.equal(refused.status, 503);
    assert.equal(await refused.text(), 'unavailable');
    httpGate.release();
    assert.equal(await (await accepted).text(), 'committed');
    workerGate.release();
    await worker;
    assert.deepEqual(await draining, { drained: true, pending: 0 });
  } finally {
    httpGate.release();
    workerGate.release();
    await Promise.allSettled([accepted, worker]);
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
