import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceTechnicalAlert, initialAlertState, type AlertPolicy, type AlertState } from '../src/domain/technicalAlertLifecycle.ts';
import type { RiskAssessment, RiskLevel } from '../src/domain/technicalRisk.ts';

const policy: AlertPolicy = { recoveryForMs: 2000, recoveryMaxGapMs: 1000, reminderEveryMs: 5000 };
function assessment(level: RiskLevel, at: number): RiskAssessment {
  if (level === 'unknown') return {level, reason: 'stale', observed: null, observedAtMs: null, sustainedForMs: null, threshold: null};
  const reason = {normal: 'below_threshold', pending: 'awaiting_duration', warning: 'warning_sustained', critical: 'critical_sustained'} as const;
  return {level, reason: reason[level], observed: level === 'normal' ? 10 : 100, observedAtMs: at,
    sustainedForMs: level === 'normal' ? null : 1000, threshold: 70};
}
function harness() {
  let state = initialAlertState();
  return {
    get state(): AlertState { return state; },
    step(level: RiskLevel, now: number, observed = now) {
      const result = advanceTechnicalAlert(state, assessment(level, observed), now, policy);
      state = result.state;
      return result.notices.map(n => [n.sequence, n.kind, n.severity]);
    }
  };
}
test('opening, escalation and deescalation produce ordered distinct notice intents', () => {
  const h = harness();
  assert.deepEqual(h.step('normal', 1000), []);
  assert.deepEqual(h.step('pending', 2000), []);
  assert.deepEqual(h.step('warning', 3000), [[1, 'opened', 'warning']]);
  assert.deepEqual(h.step('warning', 4000), []);
  assert.deepEqual(h.step('critical', 5000), [[2, 'escalated', 'critical']]);
  assert.deepEqual(h.step('pending', 6000), []);
  assert.equal(h.state.severity, 'critical');
  assert.deepEqual(h.step('warning', 7000), [[3, 'deescalated', 'warning']]);
});
test('reminders require fresh observations and the configured interval', () => {
  const h = harness();
  h.step('warning', 1000);
  assert.deepEqual(h.step('warning', 5999), []);
  assert.deepEqual(h.step('warning', 6000, 5999), []);
  assert.deepEqual(h.step('warning', 6000), [[2, 'reminder', 'warning']]);
  assert.deepEqual(h.step('warning', 7000), []);
});
test('recovery requires continuous observed normal duration, not elapsed evaluation time', () => {
  const h = harness();
  h.step('critical', 1000);
  assert.deepEqual(h.step('normal', 2000), []);
  assert.deepEqual(h.step('normal', 3000), []);
  assert.deepEqual(h.step('normal', 4000, 3000), []);
  assert.deepEqual(h.step('normal', 5000), []); // gap restarts the recovery dwell
  assert.deepEqual(h.step('normal', 6000), []);
  assert.deepEqual(h.step('normal', 7000), [[2, 'recovered', null]]);
  assert.equal(h.state.severity, null);
  assert.deepEqual(h.step('warning', 8000), [[3, 'opened', 'warning']]);
});
test('missing telemetry never resolves a live risk and repeated unknown is grouped', () => {
  const h = harness();
  h.step('critical', 1000);
  h.step('normal', 2000);
  assert.deepEqual(h.step('unknown', 3000), [[2, 'telemetry_lost', 'critical']]);
  assert.deepEqual(h.step('unknown', 4000), []);
  assert.equal(h.state.severity, 'critical');
  assert.deepEqual(h.step('normal', 5000, 2000), []);
  assert.deepEqual(h.step('normal', 5000), [[3, 'telemetry_restored', 'critical']]);
  assert.deepEqual(h.step('normal', 6000), []);
  assert.deepEqual(h.step('normal', 7000), [[4, 'recovered', null]]);
});
test('initial missing telemetry alerts without inventing risk severity and stale evaluations cannot rewind', () => {
  const h = harness();
  assert.deepEqual(h.step('unknown', 1000), [[1, 'telemetry_lost', null]]);
  assert.deepEqual(h.step('critical', 2000), [[2, 'telemetry_restored', null], [3, 'opened', 'critical']]);
  assert.deepEqual(h.step('normal', 1000), []);
  assert.equal(h.state.lastEvaluatedAtMs, 2000);
  assert.equal(h.state.severity, 'critical');
});
test('invalid policy and future observations fail explicitly; state input remains unchanged', () => {
  const state = initialAlertState();
  assert.throws(() => advanceTechnicalAlert(state, assessment('warning', 2000), 1000, policy), RangeError);
  assert.throws(() => advanceTechnicalAlert(state, assessment('unknown', 1000), 1000, {...policy, reminderEveryMs: 0}), RangeError);
  advanceTechnicalAlert(state, assessment('warning', 1000), 1000, policy);
  assert.deepEqual(state, initialAlertState());
});
