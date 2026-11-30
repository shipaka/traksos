import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyFleetDueDate } from '../src/domain/fleetDueDate.js';

const base = { today: '2026-11-29', source: 'owner_confirmed', leadDays: 7 };
const classify = (dueDate: unknown, overrides: Partial<Parameters<typeof classifyFleetDueDate>[0]> = {}) =>
  classifyFleetDueDate({ ...base, dueDate, ...overrides });

test('classifies overdue, due today, upcoming boundary and scheduled separately', () => {
  assert.deepEqual(classify('2026-11-28'), { status: 'overdue', daysRemaining: -1, source: 'owner_confirmed' });
  assert.equal(classify('2026-11-29').status, 'due_today');
  assert.deepEqual(classify('2026-12-06'), { status: 'upcoming', daysRemaining: 7, source: 'owner_confirmed' });
  assert.equal(classify('2026-12-07').status, 'scheduled');
});

test('no implicit lead time; zero does not mark tomorrow upcoming', () => {
  assert.equal(classify('2026-11-30', { leadDays: 0 }).status, 'scheduled');
  for (const leadDays of [undefined, null, -1, 1.5, Infinity, '7']) {
    assert.deepEqual(classify('2026-11-30', { leadDays }), { status: 'unknown', daysRemaining: null, reason: 'invalid_threshold' });
  }
});

test('missing and impossible civil dates are unknown, not overdue', () => {
  for (const dueDate of [null, undefined, '']) assert.deepEqual(classify(dueDate), { status: 'unknown', daysRemaining: null, reason: 'missing_date' });
  for (const dueDate of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-11-9', '2026-11-29T00:00:00Z', 0, '0000-01-01']) {
    assert.deepEqual(classify(dueDate), { status: 'unknown', daysRemaining: null, reason: 'invalid_date' });
  }
});

test('unconfirmed dates do not generate false overdue status', () => {
  for (const source of [undefined, null, 'estimated', 'integration_unconfirmed']) {
    assert.deepEqual(classify('2026-11-01', { source }), { status: 'unknown', daysRemaining: null, reason: 'unconfirmed_source' });
  }
});

test('preserves confirmed source and exact civil-day arithmetic across leap and DST dates', () => {
  assert.deepEqual(classify('2028-03-01', { today: '2028-02-28', source: 'document' }), { status: 'upcoming', daysRemaining: 2, source: 'document' });
  assert.deepEqual(classify('2026-03-30', { today: '2026-03-28', source: 'integration_confirmed' }), { status: 'upcoming', daysRemaining: 2, source: 'integration_confirmed' });
});

test('invalid evaluation date never silently substitutes server time', () => {
  assert.deepEqual(classify('2026-11-29', { today: '2026-02-30' }), { status: 'unknown', daysRemaining: null, reason: 'invalid_today' });
});
