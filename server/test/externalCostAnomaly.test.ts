import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareExternalCost, type CostWindow } from '../src/domain/externalCostAnomaly.ts';

const baseline: CostWindow = {
  serviceKey: 'sms', currency: 'RUB', startDay: '2026-11-01', endDay: '2026-11-08',
  complete: true, amountMinor: 10000, usage: { unit: 'message', count: 100 },
};
const current: CostWindow = {
  ...baseline, startDay: '2026-11-08', endDay: '2026-11-15',
  amountMinor: 15000, usage: { unit: 'message', count: 150 },
};
const policy = { minimumIncreaseMinor: 1000, increaseBps: 2000 };
const asOf = '2026-11-15';
const compare = (b = baseline, c = current) => compareExternalCost(b, c, policy, asOf);

test('volume growth and unit cost are separate facts', () => {
  assert.deepEqual(compare(), {
    status: 'increase', deltaMinor: 5000, growthBps: 5000,
    baselineMinor: 10000, currentMinor: 15000, currency: 'RUB',
    usageComparison: 'increased', unitCostComparison: 'unchanged',
  });
  const result = compare(baseline, { ...current, usage: { unit: 'message', count: 100 } });
  assert.equal(result.status, 'increase');
  if (result.status !== 'unknown') assert.equal(result.unitCostComparison, 'increased');
});

test('both absolute and relative thresholds must be met exactly', () => {
  assert.equal(compare(baseline, { ...current, amountMinor: 11999 }).status, 'normal');
  assert.equal(compare(baseline, { ...current, amountMinor: 12000 }).status, 'increase');
  assert.equal(compare({ ...baseline, amountMinor: 100 }, { ...current, amountMinor: 999 }).status, 'normal');
  assert.equal(compare(baseline, { ...current, amountMinor: 8000 }).status, 'normal');
});

test('zero baseline is not infinite percentage and missing data is not zero', () => {
  const result = compare({ ...baseline, amountMinor: 0 });
  assert.equal(result.status, 'new_spend');
  if (result.status !== 'unknown') assert.equal(result.growthBps, null);
  assert.deepEqual(compare({ ...baseline, amountMinor: null }), { status: 'unknown', reason: 'incomplete_data' });
  assert.deepEqual(compare(baseline, { ...current, complete: false }), { status: 'unknown', reason: 'incomplete_data' });
});

test('different services, currencies, overlap, partial and invalid periods fail closed', () => {
  assert.deepEqual(compare(baseline, { ...current, currency: 'USD' }), { status: 'unknown', reason: 'different_scope' });
  assert.deepEqual(compare(baseline, { ...current, serviceKey: 'hosting' }), { status: 'unknown', reason: 'different_scope' });
  for (const patch of [
    { startDay: '2026-11-07', endDay: '2026-11-14' },
    { endDay: '2026-11-14' },
    { startDay: '2026-11-09', endDay: '2026-11-16' },
    { startDay: '2026-02-30' },
  ]) assert.deepEqual(compare(baseline, { ...current, ...patch }), { status: 'unknown', reason: 'incomparable_periods' });
});

test('missing or incompatible usage never implies zero unit cost', () => {
  for (const usage of [null, { unit: 'call', count: 100 }, { unit: 'message', count: 0 }]) {
    const result = compare(baseline, { ...current, usage });
    assert.equal(result.status, 'increase');
    if (result.status !== 'unknown') assert.equal(result.unitCostComparison, 'unknown');
  }
});

test('invalid input and unsafe monetary values rejected; extreme ratios never overflow', () => {
  for (const amountMinor of [-1, 0.1, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(compare(baseline, { ...current, amountMinor }), { status: 'unknown', reason: 'invalid_input' });
  }
  assert.equal(compareExternalCost(baseline, current, { ...policy, increaseBps: 0 }, asOf).status, 'unknown');
  const result = compare({ ...baseline, amountMinor: 1 }, { ...current, amountMinor: Number.MAX_SAFE_INTEGER });
  assert.equal(result.status, 'increase');
  if (result.status !== 'unknown') assert.equal(result.growthBps, null);
});
