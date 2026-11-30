import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  projectExternalCost, compareProjectedExternalCost,
  type ExpensePeriod, type ExpenseFact, type ExpenseCoverage,
} from '../src/domain/externalCostEvidence.ts';

const scope = { accountingKey: 'org-a', serviceKey: 'sms', currency: 'RUB' };
const period: ExpensePeriod = { ...scope, startDay: '2026-11-01', endDay: '2026-11-03' };
const asOf = '2026-11-05';
const coverage: ExpenseCoverage[] = ['2026-11-01', '2026-11-02'].map(day => ({
  ...scope, day, complete: true, usage: {unit: 'message', count: 100},
}));
const fact: ExpenseFact = {
  ...scope, operationKey: 'posting-1', sourceRef: 'invoice-1', day: '2026-11-01',
  state: 'reconciled', category: 'variable', kind: 'charge', amountMinor: 10000,
};
const project = (facts: ExpenseFact[] = [fact], rows = coverage) => projectExternalCost(period, facts, rows, asOf);

test('reconciled charges and credits, fixed/variable costs, estimates and usage are separate', () => {
  const result = project([
    fact,
    {...fact, operationKey: 'posting-2', sourceRef: 'invoice-2', category: 'fixed', amountMinor: 5000},
    {...fact, operationKey: 'posting-3', sourceRef: 'credit-1', kind: 'credit', amountMinor: 2000},
    {...fact, operationKey: 'forecast-1', sourceRef: 'forecast', state: 'estimate', amountMinor: 90000},
  ]);
  assert.equal(result.status, 'complete');
  assert.equal(result.window.amountMinor, 13000);
  assert.deepEqual(result.actual, {chargesMinor: 15000, creditsMinor: 2000, fixedNetMinor: 5000, variableNetMinor: 8000, unclassifiedNetMinor: 0});
  assert.equal(result.estimateCount, 1);
  assert.deepEqual(result.evidenceRefs, ['credit-1', 'invoice-1', 'invoice-2']);
  assert.deepEqual(result.window.usage, {unit: 'message', count: 200});
});

test('zero spend is proven only by complete coverage, pending evidence blocks', () => {
  const result = project([]);
  assert.equal(result.status, 'complete');
  assert.equal(result.window.amountMinor, 0);
  assert.deepEqual(project([], []), {status: 'unknown', reason: 'coverage_gap'});
  assert.deepEqual(project([], [coverage[0]]), {status: 'unknown', reason: 'coverage_gap'});
  assert.deepEqual(project([], [{...coverage[0], complete: false}, coverage[1]]), {status: 'unknown', reason: 'coverage_gap'});
  assert.deepEqual(project([{...fact, state: 'pending'}]), {status: 'unknown', reason: 'unreconciled'});
});

test('duplicate postings or coverage must not be double counted', () => {
  assert.deepEqual(project([fact, fact]), {status: 'unknown', reason: 'duplicate_evidence'});
  assert.deepEqual(project([fact, {...fact, amountMinor: 42}]), {status: 'unknown', reason: 'duplicate_evidence'});
  assert.deepEqual(project([], [coverage[0], coverage[0]]), {status: 'unknown', reason: 'duplicate_evidence'});
  const result = project([fact, {...fact, operationKey: 'posting-2'}]);
  assert.equal(result.status, 'complete');
  assert.equal(result.window.amountMinor, 20000);
  assert.deepEqual(result.evidenceRefs, ['invoice-1']);
});

test('scope mismatch or out-of-period evidence is rejected, not silently discarded', () => {
  for (const patch of [{accountingKey: 'org-b'}, {currency: 'USD'}, {serviceKey: 'bank'}]) {
    assert.deepEqual(project([{...fact, ...patch}]), {status: 'unknown', reason: 'scope_mismatch'});
    assert.deepEqual(project([], [{...coverage[0], ...patch}, coverage[1]]), {status: 'unknown', reason: 'scope_mismatch'});
  }
  assert.deepEqual(project([{...fact, day: period.endDay}]), {status: 'unknown', reason: 'invalid_input'});
  assert.equal(projectExternalCost(period, [], coverage, '2026-11-02').status, 'unknown');
});

test('incomplete or incompatible usage does not invalidate verified actual spend', () => {
  for (const usage of [null, {unit: 'minute', count: 20}]) {
    const result = project([fact], [coverage[0], {...coverage[1], usage}]);
    assert.equal(result.status, 'complete');
    assert.equal(result.window.amountMinor, 10000);
    assert.equal(result.window.usage, null);
  }
});

test('negative net, overflow and unsafe amounts are never reported as zero or rounded', () => {
  assert.deepEqual(project([{...fact, kind: 'credit'}]), {status: 'unknown', reason: 'unsupported_total'});
  assert.deepEqual(project([{...fact, amountMinor: Number.MAX_SAFE_INTEGER}, {...fact, operationKey: 'posting-2'}]), {status: 'unknown', reason: 'unsupported_total'});
  assert.deepEqual(project([{...fact, amountMinor: -1}]), {status: 'unknown', reason: 'invalid_input'});
});

test('projected comparison refuses mixed accounting scopes and incomplete source', () => {
  const baseline = project();
  const next = {...period, startDay: '2026-11-03', endDay: '2026-11-05'};
  const rows = coverage.map((row, i) => ({...row, day: i === 0 ? '2026-11-03' : '2026-11-04'}));
  const current = projectExternalCost(next, [{...fact, operationKey: 'posting-2', day: next.startDay, amountMinor: 15000}], rows, asOf);
  const policy = {minimumIncreaseMinor: 1000, increaseBps: 2000};
  assert.equal(compareProjectedExternalCost(baseline, current, policy, asOf).status, 'increase');
  const other = projectExternalCost({...next, accountingKey: 'org-b'}, [], rows.map(row => ({...row, accountingKey: 'org-b'})), asOf);
  assert.deepEqual(compareProjectedExternalCost(baseline, other, policy, asOf), {status: 'unknown', reason: 'different_scope'});
  assert.deepEqual(compareProjectedExternalCost(project([], []), current, policy, asOf), {status: 'unknown', reason: 'incomplete_data'});
});
