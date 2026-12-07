import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ShutdownWork } from '../src/http/shutdownWork.ts';
import { ReleaseReadiness } from '../src/http/releaseReadiness.ts';

const revision = 'a'.repeat(40);
function gate() {
  let resolve!: (ok: boolean) => void;
  const wait = new Promise<boolean>(r => { resolve = r; });
  return { wait, resolve };
}

test('readiness requires fresh successful DB evidence and full revision', async () => {
  const work = new ShutdownWork();
  let ok = true, calls = 0;
  const ready = new ReleaseReadiness(work, revision, true, async () => { calls++; return ok; }, 1000);
  assert.deepEqual(await ready.check(), { ready: true, reason: 'ready', buildRevision: revision, sandbox: true });
  ok = false;
  assert.equal((await ready.check()).reason, 'db_unavailable');
  assert.equal(calls, 2);
  const unknown = new ReleaseReadiness(work, 'unknown', false, async () => assert.fail('must not probe'), 1000);
  assert.deepEqual(await unknown.check(), { ready: false, reason: 'unknown_revision', buildRevision: null, sandbox: false });
});

test('timeout retains actual DB work, blocks duplicate probes and prevents false drain', async () => {
  const work = new ShutdownWork(), db = gate();
  let calls = 0;
  const ready = new ReleaseReadiness(work, revision, true, () => { calls++; return db.wait; }, 1);
  try {
    assert.equal((await ready.check()).reason, 'db_timeout');
    assert.equal((await ready.check()).reason, 'probe_busy');
    assert.equal(calls, 1);
    assert.deepEqual(await work.drain(0), { drained: false, pending: 1 });
  } finally {
    db.resolve(true);
    await work.drain(1000);
  }
  assert.equal((await ready.check()).reason, 'draining');
});

test('admission closed during successful probe cannot produce ready', async () => {
  const work = new ShutdownWork(), db = gate();
  const ready = new ReleaseReadiness(work, revision, false, () => db.wait, 1000);
  const pending = ready.check();
  work.stopAdmission();
  db.resolve(true);
  assert.equal((await pending).reason, 'draining');
  assert.deepEqual(await work.drain(1000), { drained: true, pending: 0 });
});

test('probe failure does not expose raw errors and later checks can recover', async () => {
  const work = new ShutdownWork();
  let calls = 0;
  const ready = new ReleaseReadiness(work, revision, false, async () => {
    if (++calls === 1) throw new Error('private-db-details');
    return true;
  }, 1000);
  const first = await ready.check();
  assert.equal(first.reason, 'db_unavailable');
  assert.equal(JSON.stringify(first).includes('private-db-details'), false);
  assert.equal((await ready.check()).ready, true);
});
