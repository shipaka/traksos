import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DiagnosticWriteBudget } from '../src/services/diagnosticWriteBudget.ts';
import { setup } from './helpers.ts';

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test('diagnostic budget: immediate success and failures release their slots', async () => {
  const budget = new DiagnosticWriteBudget(100, 1);
  assert.equal(await budget.run(async () => {}), 'stored');
  assert.equal(await budget.run(() => { throw new Error('sync'); }), 'failed');
  assert.equal(await budget.run(async () => { throw new Error('async'); }), 'failed');
  assert.equal(await budget.run(async () => {}), 'stored');
});

test('diagnostic budget: timeout does not release a still-running write or retry', async () => {
  const budget = new DiagnosticWriteBudget(10, 1);
  const blocked = deferred();
  let attempts = 0;
  assert.equal(await budget.run(() => { attempts++; return blocked.promise; }), 'timeout');
  assert.equal(await budget.run(async () => { attempts++; }), 'saturated');
  assert.equal(attempts, 1);
  blocked.reject(new Error('late failure'));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(await budget.run(async () => { attempts++; }), 'stored');
  assert.equal(attempts, 2);
});

test('diagnostic budget: two outstanding writes cap additional work', async () => {
  const budget = new DiagnosticWriteBudget(100, 2);
  const a = deferred(), b = deferred();
  const first = budget.run(() => a.promise);
  const second = budget.run(() => b.promise);
  assert.equal(await budget.run(async () => { assert.fail('must not start'); }), 'saturated');
  a.resolve(); b.resolve();
  assert.deepEqual(await Promise.all([first, second]), ['stored', 'stored']);
});

test('diagnostic budget: reject unsafe limits', () => {
  for (const [ms, slots] of [[0, 1], [Infinity, 1], [100, 0], [100, 1.5]]) {
    assert.throws(() => new DiagnosticWriteBudget(ms, slots), RangeError);
  }
});

test('HTTP diagnostics: stalled insert does not indefinitely block the original error', {timeout:60000}, async () => {
  const t = await setup();
  const blocked = deferred();
  const original = t.db.query;
  let attempts = 0;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  try {
    t.app.router.get('/api/test-diagnostic-outage', false, () => { throw new Error('injected'); });
    t.db.query = async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
      if (sql.startsWith('insert into diagnostic_events')) {
        attempts++;
        await blocked.promise;
        return [];
      }
      return original<T>(sql, params);
    };
    const responses = await Promise.race([
      Promise.all(Array.from({length: 3}, () => t.api('GET', '/api/test-diagnostic-outage'))),
      new Promise<never>((_, reject) => {
        watchdog = setTimeout(() => reject(new Error('original response blocked')), 5000);
      }),
    ]);
    assert.deepEqual(responses.map(r => r.status), [500, 500, 500]);
    assert.equal(new Set(responses.map(r => r.body.requestId)).size, 3);
    assert.equal(attempts, 2);
  } finally {
    if (watchdog !== undefined) clearTimeout(watchdog);
    // Release the artificial DB stall before closing the test database.
    blocked.reject(new Error('injected storage failure'));
    await new Promise<void>(resolve => setImmediate(resolve));
    t.db.query = original;
    await t.close();
  }
});
