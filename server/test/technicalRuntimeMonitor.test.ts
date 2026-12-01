import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TechnicalRuntimeMonitor, type RuntimeSchedule } from '../src/services/technicalRuntimeMonitor.ts';
import type { RuntimeSnapshot } from '../src/services/technicalRuntimeMetrics.ts';
import type { RiskPolicy } from '../src/domain/technicalRisk.ts';

const policy: RiskPolicy = { direction: 'high', warning: 70, critical: 90,
  warningForMs: 2000, criticalForMs: 2000, maxAgeMs: 1000, maxGapMs: 1000 };
const options = { intervalMs: 1000, maxCpuIntervalMs: 1500, maxEntriesPerMetric: 10, retentionMs: 10000 };
const metric = 'process_cpu_one_core_percent';
function harness() {
  let at = 1000, reads = 0, cancels = 0, fail = false;
  const callbacks: (() => void)[] = [];
  const schedule: RuntimeSchedule = (tick, interval) => {
    assert.equal(interval, 1000);
    callbacks.push(tick);
    return () => { cancels++; };
  };
  const read = (): RuntimeSnapshot => {
    reads++;
    if (fail) throw new Error('unavailable');
    return { atMs: at, monotonicMs: at, rssBytes: 100, heapUsedBytes: 50, cpuMicros: at * 950 };
  };
  const monitor = new TechnicalRuntimeMonitor(options, read, schedule);
  return { monitor, callbacks, get reads() { return reads; }, get cancels() { return cancels; },
    advance(ms = 1000) { at += ms; }, get at() { return at; }, setFail(v: boolean) { fail = v; },
    snap() { return monitor.snapshot(metric, policy, at); } };
}
test('explicit start, one timer, initial baseline and periodic assessment', () => {
  const h = harness();
  assert.equal(h.reads, 0);
  assert.equal(h.snap().running, false);
  assert.equal(h.monitor.start(), true);
  assert.equal(h.monitor.start(), false);
  assert.equal(h.callbacks.length, 1);
  assert.equal(h.snap().latestMissing, 'baseline_required');
  for (let i = 0; i < 3; i++) { h.advance(); h.callbacks[0]!(); }
  assert.equal(h.snap().assessment.level, 'critical');
  assert.equal(h.reads, 4);
  assert.equal(h.monitor.stop(), true);
  assert.equal(h.monitor.stop(), false);
  assert.equal(h.cancels, 1);
  assert.equal(h.snap().assessment.level, 'unknown');
});
test('old callbacks cannot record after stop or restart', () => {
  const h = harness();
  h.monitor.start();
  h.monitor.stop();
  h.advance();
  h.callbacks[0]!();
  assert.equal(h.reads, 1);
  h.monitor.start();
  h.advance();
  h.callbacks[0]!();
  assert.equal(h.reads, 2);
  h.callbacks[1]!();
  assert.equal(h.reads, 3);
  assert.equal(h.snap().assessment.level, 'pending');
  h.monitor.stop();
});
test('failed source resets continuity and later observations recover from baseline', () => {
  const h = harness();
  h.monitor.start();
  for (let i = 0; i < 3; i++) { h.advance(); h.callbacks[0]!(); }
  assert.equal(h.snap().assessment.level, 'critical');
  h.setFail(true); h.advance(); h.callbacks[0]!();
  assert.equal(h.snap().lastBatch, 'failed');
  assert.equal(h.snap().assessment.level, 'unknown');
  h.setFail(false); h.advance(); h.callbacks[0]!();
  assert.equal(h.snap().latestMissing, 'baseline_required');
  assert.equal(h.snap().lastBatch, 'recorded');
  h.monitor.stop();
});
test('reentrant sampling does not create overlapping or duplicate reads', () => {
  let callback: (() => void) | undefined;
  let reads = 0;
  const monitor = new TechnicalRuntimeMonitor(options, () => {
    reads++;
    callback?.();
    return {atMs: 1000, monotonicMs: 1000, rssBytes: 100, heapUsedBytes: 50, cpuMicros: 0};
  }, tick => { callback = tick; return () => {}; });
  monitor.start();
  assert.equal(reads, 1);
  assert.equal(monitor.snapshot(metric, policy, 1000).latestMissing, 'baseline_required');
  monitor.stop();
});
test('invalid timer configuration and failed scheduling do not report running', () => {
  assert.throws(() => new TechnicalRuntimeMonitor({...options, intervalMs: 0}), RangeError);
  assert.throws(() => new TechnicalRuntimeMonitor({...options, maxCpuIntervalMs: 999}), RangeError);
  const monitor = new TechnicalRuntimeMonitor(options, undefined, () => { throw new Error('scheduler'); });
  assert.throws(() => monitor.start(), /scheduler/);
  assert.equal(monitor.snapshot(metric, policy, 1000).running, false);
});
