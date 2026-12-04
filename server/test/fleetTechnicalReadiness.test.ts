import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fleetTechnicalReadiness, type ReadinessEvidence } from '../src/domain/fleetTechnicalReadiness.ts';
const period = { fromMs: 0, toMs: 100 };
const member = (vehicleId: string, fromMs = 0, toMs = 100) => ({ vehicleId, fromMs, toMs });
const evidence = (vehicleId: string, state: 'ready' | 'down', fromMs: number, toMs: number, confirmed = true): ReadinessEvidence =>
  ({ vehicleId, state, fromMs, toMs, confirmed });

test('known and unknown time are separate; readiness never assumes missing data is ready', () => {
  const r = fleetTechnicalReadiness(period, [member('a')], [
    evidence('a', 'ready', 0, 40), evidence('a', 'down', 40, 60), evidence('a', 'ready', 60, 100, false),
  ]);
  assert.equal(r.readyMs, 40);
  assert.equal(r.downMs, 20);
  assert.equal(r.unknownMs, 40);
  assert.equal(r.readinessPct, 66.67);
  assert.equal(r.coveragePct, 60);
});

test('overlapping membership and duplicate evidence never double count; conflicts remain unknown', () => {
  const r = fleetTechnicalReadiness(period, [member('a'), member('a', 20, 80)], [
    evidence('a', 'ready', 0, 80), evidence('a', 'ready', 0, 80), evidence('a', 'down', 60, 100),
  ]);
  assert.equal(r.exposureMs, 100);
  assert.equal(r.readyMs, 60);
  assert.equal(r.downMs, 20);
  assert.equal(r.unknownMs, 20);
  assert.equal(r.conflictMs, 20);
  assert.equal(r.readinessPct, 75);
});

test('clips period and membership; excludes nonmembers and weights by known vehicle-time', () => {
  const r = fleetTechnicalReadiness(period, [member('a', 20, 120), member('b', 0, 20), member('outside', 100, 120)], [
    evidence('a', 'ready', 0, 120), evidence('b', 'down', 0, 100), evidence('foreign', 'ready', 0, 100),
  ]);
  assert.equal(r.vehicleCount, 2);
  assert.equal(r.exposureMs, 100);
  assert.equal(r.readinessPct, 80);
  assert.equal(r.coveragePct, 100);
});

test('membership gaps and unknown-only fleets do not imply readiness', () => {
  const r = fleetTechnicalReadiness(period, [member('a', 0, 20), member('a', 40, 60)], []);
  assert.equal(r.exposureMs, 40);
  assert.equal(r.unknownMs, 40);
  assert.equal(r.readinessPct, null);
  assert.equal(r.coveragePct, 0);
  const empty = fleetTechnicalReadiness(period, [], []);
  assert.equal(empty.readinessPct, null);
  assert.equal(empty.coveragePct, null);
});

test('invalid periods and malformed evidence fail closed', () => {
  assert.throws(() => fleetTechnicalReadiness({ fromMs: 10, toMs: 10 }, [], []), RangeError);
  assert.throws(() => fleetTechnicalReadiness(period, [member('a', 1, 0)], []), RangeError);
  assert.throws(() => fleetTechnicalReadiness(period, [member('a')], [evidence('a', 'ready', 0, NaN)]), RangeError);
});
