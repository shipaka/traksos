import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessTechnicalRisk, type RiskPolicy, type RiskSample } from '../src/domain/technicalRisk.ts';

// Synthetic units/thresholds: not production defaults.
const high: RiskPolicy = { direction: 'high', warning: 70, critical: 90,
  warningForMs: 2000, criticalForMs: 2000, maxAgeMs: 1000, maxGapMs: 1000 };
const points = (...values: number[]): RiskSample[] => values.map((value, i) => ({ atMs: 10000 + i * 1000, value }));
const assess = (values: number[], p = high) =>
  assessTechnicalRisk(points(...values), p, 10000 + Math.max(0, values.length - 1) * 1000);
test('normal, pending, sustained warning and critical are distinct', () => {
  assert.equal(assess([50, 60, 69]).level, 'normal');
  assert.equal(assess([60, 70, 71]).level, 'pending');
  assert.deepEqual(assess([70, 80, 85]), { level: 'warning', reason: 'warning_sustained',
    observed: 85, observedAtMs: 12000, sustainedForMs: 2000, threshold: 70 });
  assert.equal(assess([70, 80, 95]).level, 'warning');
  assert.equal(assess([90, 92, 95]).level, 'critical');
});
test('one spike does not prove duration, and a normal sample breaks continuity', () => {
  assert.equal(assess([100]).level, 'pending');
  assert.equal(assess([90, 90, 60, 99]).level, 'pending');
  assert.equal(assess([90, 90, 90, 60]).level, 'normal');
});
test('gaps and evaluation time cannot manufacture observed duration', () => {
  const result = assessTechnicalRisk([{atMs: 1000, value: 99}, {atMs: 5000, value: 99}], high, 5900);
  assert.equal(result.level, 'pending');
  assert.equal(result.sustainedForMs, 0);
  assert.equal(assessTechnicalRisk(points(90, 90), high, 12000).level, 'pending');
});
test('missing, stale, non-finite, future and duplicate or reversed observations are unknown', () => {
  assert.equal(assess([]).reason, 'no_samples');
  assert.equal(assessTechnicalRisk(points(90), high, 11001).reason, 'stale');
  for (const samples of [points(NaN), points(Infinity), [{atMs: 10001, value: 90}],
    [{atMs: 10000, value: 70}, {atMs: 10000, value: 90}],
    [{atMs: 10000, value: 70}, {atMs: 9999, value: 90}]] ) {
    assert.equal(assessTechnicalRisk(samples, high, 10000).reason, 'invalid_samples');
  }
});
test('low direction for metrics such as remaining disk space', () => {
  const low: RiskPolicy = { ...high, direction: 'low', warning: 20, critical: 10 };
  assert.equal(assess([40, 30, 21], low).level, 'normal');
  assert.equal(assess([20, 18, 15], low).level, 'warning');
  assert.equal(assess([10, 9, 8], low).level, 'critical');
});
test('invalid configuration fails explicitly; zero dwell only when configured', () => {
  for (const policy of [{ ...high, critical: 60 }, { ...high, maxGapMs: 0 },
    { ...high, warningForMs: -1 }, { ...high, critical: Infinity }]) {
    assert.throws(() => assess([99], policy), RangeError);
  }
  assert.throws(() => assessTechnicalRisk(points(90), high, NaN), RangeError);
  assert.equal(assess([90], { ...high, criticalForMs: 0 }).level, 'critical');
});
