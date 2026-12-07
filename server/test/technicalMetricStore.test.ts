import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { TechnicalMetricStore, type TechnicalSample } from '../src/services/technicalMetricStore.ts';

test('technical history preserves measurements and missing states; rejects conflicting duplicates', async () => {
  const t = await setup();
  try {
    const store = new TechnicalMetricStore(t.db);
    const runId = randomUUID();
    const sample: TechnicalSample = { runId, metric: 'process_cpu_one_core_percent', observedAtMs: 1000, status: 'observed', value: 150 };
    const results = await Promise.all([store.record(sample), store.record(sample)]);
    assert.deepEqual(results.sort(), ['duplicate', 'inserted']);
    await assert.rejects(store.record({...sample, value: 99}), /conflicting technical observation/);
    await store.record({...sample, observedAtMs: 2000, status: 'interval_gap', value: null});
    await store.record({...sample, observedAtMs: 3000, value: 0});
    const other = randomUUID();
    await store.record({...sample, runId: other, value: 2});
    const recent = await store.recent(runId, sample.metric, 2);
    assert.equal(recent.truncated, true);
    assert.deepEqual(recent.readings.map(r => [r.observedAtMs, r.status, r.value]), [
      [2000, 'interval_gap', null], [3000, 'observed', 0]
    ]);
    assert.equal((await store.recent(runId, sample.metric, 3)).readings[0]!.value, 150);
    assert.equal((await store.recent(other, sample.metric, 3)).readings.length, 1);
    assert.equal((await store.recent(runId, 'process_rss_bytes', 3)).readings.length, 0);
  } finally { await t.close(); }
});

test('validation and database constraints prohibit nonfinite values, invalid missing states and uncontrolled limits', async () => {
  const t = await setup();
  try {
    const store = new TechnicalMetricStore(t.db);
    const sample: TechnicalSample = { runId: randomUUID(), metric: 'filesystem_available_bytes', observedAtMs: 1000, status: 'observed', value: 10 };
    for (const value of [-1, NaN, Infinity, 1.5]) await assert.rejects(store.record({...sample, value}), RangeError);
    await assert.rejects(store.record({...sample, status: 'timeout', value: 0}), RangeError);
    await assert.rejects(store.record({...sample, status: 'baseline_required', value: null}), RangeError);
    await assert.rejects(store.record({...sample, observedAtMs: -1}), RangeError);
    await assert.rejects(store.recent(sample.runId, sample.metric, 1001), RangeError);
    await assert.rejects(store.purge(0, 1), RangeError);
    await assert.rejects(t.db.query(`INSERT INTO technical_metric_history
      (run_id, metric, observed_at_ms, status, value) VALUES ($1, $2, $3, 'observed', 'NaN'::double precision)`,
      [sample.runId, sample.metric, 1000]));
    await assert.rejects(t.db.query(`INSERT INTO technical_metric_history
      (run_id, metric, observed_at_ms, status, value) VALUES ($1, $2, $3, 'timeout', 0)`,
      [sample.runId, sample.metric, 1000]));
    assert.equal((await store.recent(sample.runId, sample.metric, 10)).readings.length, 0);
  } finally { await t.close(); }
});

test('retention uses database receipt time, deletes only bounded batches and keeps fresh data', async () => {
  const t = await setup();
  try {
    const store = new TechnicalMetricStore(t.db);
    const sample: TechnicalSample = { runId: randomUUID(), metric: 'postgres_roundtrip_ms', observedAtMs: 1, status: 'observed', value: 2.5 };
    for (const observedAtMs of [1, 2, 3]) await store.record({...sample, observedAtMs});
    await t.db.query(`UPDATE technical_metric_history SET stored_at = now() - interval '2 days'
      WHERE run_id = $1 AND observed_at_ms IN (1, 2)`, [sample.runId]);
    const day = 86400000;
    assert.equal(await store.purge(day, 1), 1);
    assert.equal(await store.purge(day, 1), 1);
    assert.equal(await store.purge(day, 1), 0);
    const left = await store.recent(sample.runId, sample.metric, 10);
    assert.deepEqual(left.readings.map(r => r.observedAtMs), [3]);
  } finally { await t.close(); }
});
