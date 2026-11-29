import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { WorkerCycleGate } from '../src/services/workerCycleGate.ts';

const testDb = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/traksos_test';
function barrier() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

test('two independent PostgreSQL sessions cannot run the same worker cycle concurrently', { timeout: 10000 }, async () => {
  const a = new WorkerCycleGate(testDb, 1, 2000);
  const b = new WorkerCycleGate(testDb, 2, 2000);
  const entered = barrier(), finish = barrier();
  let calls = 0;
  const first = a.run('orders', async () => {
    calls++;
    entered.release();
    await finish.wait;
  });
  try {
    // Fail promptly if the database or lock could not be acquired.
    await Promise.race([entered.wait, first.then(() => assert.fail('first cycle did not enter'))]);
    assert.equal(a.pending, 1);
    assert.deepEqual(await a.run('orders', async () => assert.fail('local overlap')),
      { status: 'skipped', reason: 'local_busy' });
    assert.deepEqual(await a.run('auction', async () => assert.fail('capacity exceeded')),
      { status: 'skipped', reason: 'capacity' });
    assert.deepEqual(await b.run('orders', async () => assert.fail('remote overlap')),
      { status: 'skipped', reason: 'remote_busy' });
    assert.deepEqual(await b.run('auction', async () => {}), { status: 'completed' });
    assert.equal(calls, 1);
  } finally {
    finish.release();
    await first;
  }
  assert.deepEqual(await first, { status: 'completed' });
  assert.equal(a.pending, 0);
  assert.deepEqual(await b.run('orders', async () => { calls++; }), { status: 'completed' });
  assert.equal(calls, 2);
});

test('worker failure is uncertain, not replayed, and releases the session', { timeout: 10000 }, async () => {
  const a = new WorkerCycleGate(testDb, 1, 2000);
  const b = new WorkerCycleGate(testDb, 1, 2000);
  let calls = 0;
  assert.deepEqual(await a.run('captureReconciliation', async () => {
    calls++;
    throw Object.assign(new Error('private provider error'), { code: '40001' });
  }), { status: 'uncertain' });
  assert.equal(calls, 1);
  assert.equal(a.pending, 0);
  // A subsequent independent cycle may reconcile durable intents; the gate
  // does not re-execute the failed callback itself.
  assert.deepEqual(await b.run('captureReconciliation', async () => {}), { status: 'completed' });
});

test('database unavailable means no callback and no leaked local reservation', { timeout: 5000 }, async () => {
  const gate = new WorkerCycleGate('postgres://postgres@127.0.0.1:1/traksos_test', 1, 100);
  assert.deepEqual(await gate.run('orders', async () => assert.fail('must not run without lock')),
    { status: 'unavailable' });
  assert.equal(gate.pending, 0);
});

test('invalid configuration and unregistered worker names fail closed', async () => {
  assert.throws(() => new WorkerCycleGate(testDb, 0, 100), RangeError);
  assert.throws(() => new WorkerCycleGate(testDb, 1, Infinity), RangeError);
  const gate = new WorkerCycleGate(testDb, 1, 100);
  await assert.rejects(gate.run('constructor' as never, async () => assert.fail('unknown worker')), RangeError);
  assert.equal(gate.pending, 0);
});

test('lost lock session does not falsely complete old cycle; next owner can enter before it settles', { timeout: 15000 }, async () => {
  // Terminate ONLY the unique dedicated connection created by this test.
  // Never stop the database or any unrelated session.
  const url = new URL(testDb);
  assert.match(decodeURIComponent(url.pathname), /test/i, 'requires disposable test database');
  const applicationName = 'traksos-gate-test-' + randomUUID();
  url.searchParams.set('application_name', applicationName);
  const a = new WorkerCycleGate(url.toString(), 1, 2000);
  const b = new WorkerCycleGate(testDb, 1, 2000);
  const control = new pg.Client({ connectionString: testDb, connectionTimeoutMillis: 2000, query_timeout: 4000 });
  await control.connect();
  const entered = barrier(), finish = barrier();
  const first = a.run('orders', async () => {
    entered.release();
    await finish.wait;
  });
  try {
    await Promise.race([entered.wait, first.then(() => assert.fail('first cycle did not enter'))]);
    const sessions = await control.query<{ pid: number }>(
      'select pid from pg_stat_activity where datname=current_database() and usename=current_user and application_name=$1 and pid<>pg_backend_pid()',
      [applicationName]);
    assert.equal(sessions.rows.length, 1);
    const pid = sessions.rows[0].pid;
    const stopped = await control.query<{ stopped: boolean }>(
      'select pg_terminate_backend($1::int, 2000::bigint) as stopped', [pid]);
    assert.equal(stopped.rows[0]?.stopped, true);
    // The old operation is still in flight. Session locks cannot fence
    // arbitrary external effects after connection loss.
    assert.equal(a.pending, 1);
    assert.deepEqual(await b.run('orders', async () => {}), { status: 'completed' });
    assert.deepEqual(await a.run('orders', async () => assert.fail('local replay')), { status: 'skipped', reason: 'local_busy' });
    finish.release();
    assert.deepEqual(await first, { status: 'uncertain' });
    assert.equal(a.pending, 0);
  } finally {
    finish.release();
    await first;
    await control.end();
  }
});
