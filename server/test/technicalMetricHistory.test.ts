import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TechnicalMetricHistory } from '../src/services/technicalMetricHistory.ts';
import type { RuntimeMetric, RuntimeReading } from '../src/services/technicalRuntimeMetrics.ts';
import type { RiskPolicy } from '../src/domain/technicalRisk.ts';

const metric = 'process_cpu_one_core_percent' as const;
const policy: RiskPolicy = { direction: 'high', warning: 70, critical: 90,
  warningForMs: 2000, criticalForMs: 2000, maxAgeMs: 1000, maxGapMs: 1000 };
const batch = (atMs: number, cpu: number | null): RuntimeReading[] => {
  const memory = (name: RuntimeMetric): RuntimeReading => ({metric: name, sample: {atMs, value: 100}, missing: null});
  return [memory('process_rss_bytes'), memory('process_heap_used_bytes'),
    cpu === null ? {metric, sample: null, missing: 'unavailable'} : {metric, sample: {atMs, value: cpu}, missing: null}];
};
test('sustained measurements drive assessment and explicit gaps break continuity', () => {
  const history = new TechnicalMetricHistory(10, 10000);
  for (const at of [1000, 2000, 3000]) history.record(at, batch(at, 95));
  assert.equal(history.snapshot(metric, policy, 3000).assessment.level, 'critical');
  history.record(4000, batch(4000, null));
  const missing = history.snapshot(metric, policy, 4000);
  assert.equal(missing.assessment.level, 'unknown');
  assert.equal(missing.latestMissing, 'unavailable');
  assert.equal(missing.readings.length, 4);
  assert.equal(history.snapshot('process_rss_bytes', policy, 4000).assessment.level, 'critical');
  history.record(5000, batch(5000, 95));
  assert.equal(history.snapshot(metric, policy, 5000).assessment.level, 'pending');
  history.record(6000, batch(6000, 95));
  history.record(7000, batch(7000, 95));
  assert.equal(history.snapshot(metric, policy, 7000).assessment.level, 'critical');
});
test('bounded count and retention cannot manufacture a longer observation period', () => {
  const history = new TechnicalMetricHistory(2, 3000);
  for (const at of [1000, 2000, 3000]) history.record(at, batch(at, 95));
  const snap = history.snapshot(metric, policy, 3000);
  assert.deepEqual(snap.readings.map(r => r.atMs), [2000, 3000]);
  assert.equal(snap.assessment.level, 'pending');
  assert.equal(history.snapshot(metric, policy, 4500).assessment.reason, 'stale');
  assert.equal(history.snapshot(metric, policy, 6001).readings.length, 0);
  assert.equal(history.snapshot(metric, policy, 6001).assessment.level, 'unknown');
});
test('snapshot is defensive and a valid batch is independent of caller mutation', () => {
  const history = new TechnicalMetricHistory(5, 10000);
  const input = batch(1000, 95);
  history.record(1000, input);
  input[2]!.sample!.value = 0;
  history.snapshot(metric, policy, 1000).readings[0]!.value = 0;
  assert.equal(history.snapshot(metric, policy, 1000).assessment.observed, 95);
});
test('malformed or incomplete batch cannot partially mutate other metrics', () => {
  const history = new TechnicalMetricHistory(5, 10000);
  history.record(1000, batch(1000, 95));
  const malformed = batch(2000, 95);
  malformed[2]!.sample!.atMs = 3000;
  assert.throws(() => history.record(2000, malformed), RangeError);
  assert.throws(() => history.record(2000, batch(2000, 95).slice(0, 2)), RangeError);
  const duplicate = batch(2000, 95);
  duplicate[2] = duplicate[0]!;
  assert.throws(() => history.record(2000, duplicate), RangeError);
  assert.equal(history.snapshot('process_rss_bytes', policy, 2000).readings.length, 1);
  history.record(2000, batch(2000, 0));
  assert.equal(history.snapshot(metric, policy, 2000).assessment.level, 'normal');
});
test('clock rollback clears volatile history and fresh measurements start a new window', () => {
  const history = new TechnicalMetricHistory(5, 10000);
  history.record(2000, batch(2000, 95));
  assert.throws(() => history.record(1000, batch(1000, 95)), RangeError);
  assert.equal(history.snapshot(metric, policy, 1000).assessment.level, 'unknown');
  history.record(1000, batch(1000, 95));
  assert.equal(history.snapshot(metric, policy, 1000).assessment.level, 'pending');
  history.reset();
  assert.equal(history.snapshot(metric, policy, 1000).readings.length, 0);
});
test('invalid bounds and future history queries fail explicitly', () => {
  for (const count of [0, 10001, 1.5]) assert.throws(() => new TechnicalMetricHistory(count, 1000), RangeError);
  assert.throws(() => new TechnicalMetricHistory(5, 0), RangeError);
  const history = new TechnicalMetricHistory(5, 1000);
  history.record(2000, batch(2000, 95));
  assert.throws(() => history.snapshot(metric, policy, 1000), RangeError);
});
