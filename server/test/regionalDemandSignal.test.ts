import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRegionalDemand, type RegionalDemandInput } from '../src/domain/regionalDemandSignal.ts';

const policy = { minVisits: 30, minGrowthBps: 3000, minUnserved: 3, minShortageSlaBreaches: 4, minObservedRequests: 5 };
const input = (overrides: Partial<RegionalDemandInput> = {}): RegionalDemandInput => ({
  interest: { comparable: true, previousVisits: 100, currentVisits: 100 },
  demand: null, availableUniqueProviders: null, ...overrides,
});
test('interest alone is an early signal, never confirmed shortage', () => {
  const r = classifyRegionalDemand(input({ interest: { comparable: true, previousVisits: 100, currentVisits: 130 } }), policy);
  assert.equal(r.status, 'early_interest_signal'); assert.equal(r.confirmedShortage, false); assert.equal(r.growthPercent, 30);
});
test('actual unserved orders take precedence over interest and available provider counts', () => {
  const r = classifyRegionalDemand(input({ demand: { requests: 8, observedOutcomes: 5, unservedForLack: 3, shortageSlaBreaches: 0 }, availableUniqueProviders: 20 }), policy);
  assert.equal(r.status, 'confirmed_shortage');
});
test('shortage-attributed SLA breaches qualify independently; overlapping counts are not added', () => {
  const demand = { requests: 8, observedOutcomes: 5, unservedForLack: 2, shortageSlaBreaches: 2 };
  assert.equal(classifyRegionalDemand(input({ demand }), policy).status, 'insufficient_evidence');
  assert.equal(classifyRegionalDemand(input({ demand: { ...demand, shortageSlaBreaches: 4 } }), policy).status, 'confirmed_shortage');
});
test('zero baseline, small sample, missing data, noncomparable periods never produce a growth percentage', () => {
  for (const interest of [
    { comparable: true, previousVisits: 0, currentVisits: 100 },
    { comparable: true, previousVisits: 10, currentVisits: 100 },
    { comparable: true, previousVisits: null, currentVisits: 100 },
    { comparable: false, previousVisits: 100, currentVisits: 200 },
  ]) {
    const r = classifyRegionalDemand(input({ interest }), policy);
    assert.equal(r.growthPercent, null); assert.equal(r.status, 'insufficient_evidence');
  }
});
test('adequacy requires sufficient resolved demand and observed unique supply; zeros alone are not evidence', () => {
  const demand = { requests: 5, observedOutcomes: 5, unservedForLack: 0, shortageSlaBreaches: 0 };
  assert.equal(classifyRegionalDemand(input({ demand, availableUniqueProviders: 1 }), policy).status, 'observed_adequate');
  for (const availableUniqueProviders of [null, 0])
    assert.equal(classifyRegionalDemand(input({ demand, availableUniqueProviders }), policy).status, 'insufficient_evidence');
  assert.equal(classifyRegionalDemand(input({ demand: { ...demand, observedOutcomes: 4 }, availableUniqueProviders: 1 }), policy).status, 'insufficient_evidence');
});
test('invalid observations and implicit or invalid policies fail closed', () => {
  assert.throws(() => classifyRegionalDemand(input(), { ...policy, minUnserved: 0 }));
  assert.throws(() => classifyRegionalDemand(input({ availableUniqueProviders: -1 }), policy));
  assert.throws(() => classifyRegionalDemand(input({ demand: { requests: 1, observedOutcomes: 1, unservedForLack: 2, shortageSlaBreaches: 0 } }), policy));
});
