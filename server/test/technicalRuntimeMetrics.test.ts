import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RuntimeMetricCollector, readNodeRuntimeSnapshot, type RuntimeSnapshot } from '../src/services/technicalRuntimeMetrics.ts';

const snapshot = (atMs: number, monotonicMs: number, cpuMicros: number | null, overrides: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot =>
  ({ atMs, monotonicMs, cpuMicros, rssBytes: 128_000, heapUsedBytes: 64_000, ...overrides });
const cpu = (readings: ReturnType<RuntimeMetricCollector['collect']>) =>
  readings.find(r => r.metric === 'process_cpu_one_core_percent')!;

test('first measurement has memory values and no CPU baseline', () => {
  const collector = new RuntimeMetricCollector(1500);
  const readings = collector.collect(snapshot(1000, 100, 10000));
  assert.deepEqual(readings[0], { metric: 'process_rss_bytes', sample: { atMs: 1000, value: 128000 }, missing: null });
  assert.deepEqual(readings[1], { metric: 'process_heap_used_bytes', sample: { atMs: 1000, value: 64000 }, missing: null });
  assert.equal(cpu(readings).missing, 'baseline_required');
});

test('CPU uses monotonic elapsed time and is not clipped to one core', () => {
  const collector = new RuntimeMetricCollector(1500);
  collector.collect(snapshot(1000, 100, 10000));
  assert.equal(cpu(collector.collect(snapshot(2500, 1100, 510000))).sample?.value, 50);
  assert.equal(cpu(collector.collect(snapshot(3500, 2100, 2010000))).sample?.value, 150);
  assert.equal(cpu(collector.collect(snapshot(4500, 3100, 2010000))).sample?.value, 0);
});

test('long gaps cannot masquerade as a current CPU measurement', () => {
  const collector = new RuntimeMetricCollector(1500);
  collector.collect(snapshot(1000, 100, 0));
  assert.equal(cpu(collector.collect(snapshot(5000, 4100, 2000000))).missing, 'interval_gap');
  assert.equal(cpu(collector.collect(snapshot(6000, 5100, 2500000))).sample?.value, 50);
});

test('counter reset, invalid counters and unavailable metrics recover separately', () => {
  const collector = new RuntimeMetricCollector(1500);
  collector.collect(snapshot(1000, 100, 900000));
  assert.equal(cpu(collector.collect(snapshot(2000, 1100, 10))).missing, 'counter_reset');
  const unavailable = collector.collect(snapshot(3000, 2100, null, { rssBytes: null, heapUsedBytes: NaN }));
  assert.ok(unavailable.every(r => r.sample === null && r.missing === 'unavailable'));
  assert.equal(cpu(collector.collect(snapshot(4000, 3100, 200))).missing, 'baseline_required');
  assert.equal(cpu(collector.collect(snapshot(5000, 4100, 500200))).sample?.value, 50);
});

test('wall-clock reversal or repeated timestamp invalidates measurement and CPU baseline', () => {
  const collector = new RuntimeMetricCollector(1500);
  collector.collect(snapshot(2000, 100, 0));
  assert.ok(collector.collect(snapshot(1500, 200, 100)).every(r => r.missing === 'invalid_clock'));
  assert.ok(collector.collect(snapshot(2000, 300, 100)).every(r => r.missing === 'invalid_clock'));
  assert.equal(cpu(collector.collect(snapshot(3000, 400, 100))).missing, 'baseline_required');
});

test('invalid cadence rejected and real Node snapshot has finite process measurements', () => {
  for (const interval of [0, -1, NaN, Infinity]) assert.throws(() => new RuntimeMetricCollector(interval), RangeError);
  const observed = readNodeRuntimeSnapshot();
  assert.ok(Number.isSafeInteger(observed.atMs));
  assert.ok(Number.isFinite(observed.monotonicMs));
  assert.ok(observed.rssBytes !== null && observed.rssBytes > 0);
  assert.ok(observed.heapUsedBytes !== null && observed.heapUsedBytes > 0);
  assert.ok(observed.cpuMicros !== null && observed.cpuMicros >= 0);
});
