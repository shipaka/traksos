import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repairTotals, compareRepairRevision, canDecideRepairRevision, type RepairRevision } from '../src/domain/stoRepairRevision.ts';

const revision = (version: number, status: RepairRevision['status'] = 'sent', work = 1500000, parts = 3000000): RepairRevision =>
  ({ orderId: 'order-1', version, status, amounts: { work, parts, workDiscount: 0, partsDiscount: 0 } });

test('work and third-party parts stay separate after category discounts', () => {
  assert.deepEqual(repairTotals({ work: 1500000, parts: 3000000, workDiscount: 100000, partsDiscount: 200000 }),
    { work: 1400000, parts: 2800000, total: 4200000 });
  assert.deepEqual(repairTotals({ work: 0, parts: 0, workDiscount: 0, partsDiscount: 0 }), { work: 0, parts: 0, total: 0 });
});

test('reject unsafe or negative amounts and excessive discounts', () => {
  for (const work of [-1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => repairTotals({ work, parts: 0, workDiscount: 0, partsDiscount: 0 }), RangeError);
  assert.throws(() => repairTotals({ work: 1, parts: 0, workDiscount: 2, partsDiscount: 0 }), RangeError);
  assert.throws(() => repairTotals({ work: 0, parts: 1, workDiscount: 0, partsDiscount: 2 }), RangeError);
  assert.throws(() => repairTotals({ work: Number.MAX_SAFE_INTEGER, parts: 1, workDiscount: 0, partsDiscount: 0 }), RangeError);
});

test('compare previous offer and last accepted offer independently', () => {
  const result = compareRepairRevision(revision(10001, 'sent', 1500000, 2000000),
    revision(10000, 'rejected', 2000000, 2000000), revision(1, 'accepted', 1000000, 3000000));
  assert.deepEqual(result.previousDelta, { work: -500000, parts: 0, total: -500000 });
  assert.deepEqual(result.acceptedDelta, { work: 500000, parts: -1000000, total: -500000 });
  assert.deepEqual(compareRepairRevision(revision(1), null, null),
    { totals: { work: 1500000, parts: 3000000, total: 4500000 }, previousDelta: null, acceptedDelta: null });
});

test('reject cross-order and future comparisons, nonaccepted baseline', () => {
  assert.throws(() => compareRepairRevision(revision(2), { ...revision(1), orderId: 'foreign' }, null), RangeError);
  assert.throws(() => compareRepairRevision(revision(2), revision(3), null), RangeError);
  assert.throws(() => compareRepairRevision(revision(2), null, revision(1, 'rejected')), RangeError);
  assert.throws(() => compareRepairRevision(revision(4), revision(2), revision(3, 'accepted')), RangeError);
});

test('consent must target the current sent revision even at identical amounts', () => {
  assert.equal(canDecideRepairRevision(revision(2), 'order-1', 2), true);
  assert.equal(canDecideRepairRevision(revision(2), 'order-1', 1), false);
  assert.equal(canDecideRepairRevision(revision(2), 'other', 2), false);
  for (const status of ['draft', 'accepted', 'rejected', 'withdrawn', 'superseded'] as const)
    assert.equal(canDecideRepairRevision(revision(2, status), 'order-1', 2), false);
});
