import assert from 'node:assert/strict';
import test from 'node:test';
import { projectOrderDelay, type DelayObservation } from '../src/domain/orderDelayEvidence.ts';

const base = {
  orderId: 'order-a', scope: 'attempt-2', status: 'searching', service: 'electrician',
  scopeStartedAtMs: 1000, nowMs: 2000,
  policy: { maxAgeMs: { dispatch_availability: 300, dispatch_distance: 300, verified_road_provider: 100 } },
};
const evidence: DelayObservation = {
  orderId: base.orderId, scope: base.scope, phase: 'search',
  reason: 'availability', source: 'dispatch_availability', observedAtMs: 1900, present: true,
};
const project = (observations: DelayObservation[], changes: Partial<typeof base> = {}) =>
  projectOrderDelay({ ...base, ...changes, observations });

test('only explicit current causal evidence is public; no source metadata leaks', () => {
  assert.deepEqual(project([evidence, { ...evidence, reason: 'distance', source: 'dispatch_distance' }]),
    { phase: 'search', state: 'confirmed', reasons: ['availability', 'distance'] });
  assert.deepEqual(project([]), { phase: 'search', state: 'unknown', reasons: [] });
});
test('ignore another order, prior attempt, wrong phase, source, stale and future observations', () => {
  assert.equal(project([
    { ...evidence, orderId: 'order-b' }, { ...evidence, scope: 'attempt-1' },
    { ...evidence, phase: 'arrival' }, { ...evidence, source: 'verified_road_provider' },
    { ...evidence, observedAtMs: 900 }, { ...evidence, observedAtMs: 1699 },
    { ...evidence, observedAtMs: 2001 },
  ]).state, 'unknown');
});
test('latest retraction wins and same-time conflicts fail closed independent of order', () => {
  const retract = { ...evidence, present: false, observedAtMs: 1950 };
  assert.equal(project([retract, evidence]).state, 'unknown');
  const conflict = { ...retract, observedAtMs: evidence.observedAtMs };
  assert.equal(project([evidence, conflict]).state, 'unknown');
  assert.equal(project([conflict, evidence]).state, 'unknown');
});
test('arrival cannot use search availability; road evidence requires verified source and freshness', () => {
  const road: DelayObservation = { ...evidence, phase: 'arrival', reason: 'road_conditions',
    source: 'verified_road_provider', observedAtMs: 1950 };
  assert.deepEqual(project([{ ...evidence, phase: 'arrival' }, road], { status: 'en_route' }),
    { phase: 'arrival', state: 'confirmed', reasons: ['road_conditions'] });
  assert.equal(project([{ ...road, observedAtMs: 1899 }], { status: 'en_route' }).state, 'unknown');
});
test('terminal, on-site and remote consultation phases do not invent arrival delay', () => {
  for (const status of ['no_performer', 'arrived', 'working', 'completed', 'cancelled', 'awaiting_owner']) {
    assert.deepEqual(project([evidence], { status }), { phase: null, state: 'not_applicable', reasons: [] });
  }
  assert.equal(project([evidence], { status: 'accepted', service: 'consult' }).state, 'not_applicable');
});
test('invalid policy, scope or time cannot confirm a reason', () => {
  assert.equal(project([evidence], { scope: '' }).state, 'unknown');
  assert.equal(project([evidence], { nowMs: NaN }).state, 'unknown');
  assert.equal(project([evidence], { policy: { maxAgeMs: { ...base.policy.maxAgeMs, dispatch_availability: 0 } } }).state, 'unknown');
});
