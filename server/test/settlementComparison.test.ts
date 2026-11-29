import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSettlement, type SettlementRow } from '../src/domain/settlementComparison.ts';
const row = (statementId: string, signedMinor: number, currency = 'RUB'): SettlementRow => ({ statementId, signedMinor, currency });
const base = { currency: 'RUB', expectedSignedMinor: 10000, outcomeConfirmed: true, statementComplete: true, nowMs: 100, deadlineMs: 200 };
const compare = (rows: SettlementRow[], overrides: Partial<Parameters<typeof compareSettlement>[0]> = {}) =>
  compareSettlement({ ...base, rows, ...overrides });

test('exact match and one-kopeck discrepancy at deadline', () => {
  assert.deepEqual(compare([row('a', 10000)]), { status: 'matched', currency: 'RUB', expectedMinor: '10000', observedMinor: '10000', differenceMinor: '0', distinctRows: 1 });
  assert.deepEqual(compare([row('a', 9999)], { nowMs: 200 }), { status: 'discrepancy', currency: 'RUB', expectedMinor: '10000', observedMinor: '9999', differenceMinor: '-1', distinctRows: 1 });
});

test('partial and delayed settlements respect explicit deadline', () => {
  assert.equal(compare([]).status, 'pending');
  assert.equal(compare([], { nowMs: 200 }).status, 'discrepancy');
  assert.equal(compare([row('a', 6000)]).status, 'pending');
  assert.equal(compare([row('a', 6000), row('b', 4000)]).status, 'matched');
  assert.equal(compare([row('a', 10001)]).status, 'discrepancy');
});

test('identical statement repeats deduplicate; conflicting versions never match', () => {
  assert.equal(compare([row('a', 10000), row('a', 10000)]).status, 'matched');
  assert.deepEqual(compare([row('a', 10000), row('a', 9999)]), { status: 'unknown', reason: 'conflicting_duplicate' });
  assert.deepEqual(compare([row('a', 10000), row('a', 10000, 'USD')]), { status: 'unknown', reason: 'conflicting_duplicate' });
});

test('unknown or incomplete evidence never reports a matched settlement', () => {
  assert.deepEqual(compare([row('a', 10000)], { outcomeConfirmed: false }), { status: 'unknown', reason: 'unknown_outcome' });
  assert.deepEqual(compare([row('a', 10000)], { statementComplete: false }), { status: 'unknown', reason: 'incomplete_statement' });
  assert.deepEqual(compare([], { expectedSignedMinor: null }), { status: 'unknown', reason: 'unknown_outcome' });
});

test('currencies and movement directions must not be netted', () => {
  assert.deepEqual(compare([row('a', 10000, 'USD')]), { status: 'currency_mismatch', currencies: ['USD'] });
  assert.equal(compare([row('a', 12000), row('b', -2000)]).status, 'discrepancy');
  assert.equal(compare([row('a', -10000)], { expectedSignedMinor: -10000 }).status, 'matched');
  assert.equal(compare([row('a', -10001)], { expectedSignedMinor: -10000 }).status, 'discrepancy');
});

test('invalid amounts, row ids and clocks fail closed; large totals retain precision', () => {
  for (const invalid of [NaN, Infinity, 0, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(compare([row('a', invalid)]), { status: 'unknown', reason: 'invalid_row' });
    assert.deepEqual(compare([], { expectedSignedMinor: invalid }), { status: 'unknown', reason: 'invalid_input' });
  }
  assert.deepEqual(compare([row(' ', 10000)]), { status: 'unknown', reason: 'invalid_row' });
  assert.deepEqual(compare([], { nowMs: NaN }), { status: 'unknown', reason: 'invalid_input' });
  const result = compare([row('a', Number.MAX_SAFE_INTEGER), row('b', 2)]);
  assert.equal(result.status, 'discrepancy');
  if (result.status === 'discrepancy') assert.equal(result.observedMinor, '9007199254740993');
});
