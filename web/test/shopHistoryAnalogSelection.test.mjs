import test from 'node:test';
import assert from 'node:assert/strict';
import { isHistoryAnalogOpen, toggleHistoryAnalog, canOpenHistoryAnalog } from '../src/shopHistoryAnalogSelection.ts';

test('same product in two orders opens only the selected order', () => {
  const selected = toggleHistoryAnalog(null, 'order-a', 'part-x');
  assert.equal(isHistoryAnalogOpen(selected, 'order-a', 'part-x'), true);
  assert.equal(isHistoryAnalogOpen(selected, 'order-b', 'part-x'), false);
});

test('same order with different products opens only the selected product', () => {
  const selected = toggleHistoryAnalog(null, 'order-a', 'part-x');
  assert.equal(isHistoryAnalogOpen(selected, 'order-a', 'part-y'), false);
});

test('selecting a matching product in another order moves the open panel', () => {
  const first = toggleHistoryAnalog(null, 'order-a', 'part-x');
  const second = toggleHistoryAnalog(first, 'order-b', 'part-x');
  assert.equal(isHistoryAnalogOpen(second, 'order-a', 'part-x'), false);
  assert.equal(isHistoryAnalogOpen(second, 'order-b', 'part-x'), true);
});

test('selecting the same row again closes it', () => {
  const first = toggleHistoryAnalog(null, 'order-a', 'part-x');
  assert.equal(toggleHistoryAnalog(first, 'order-a', 'part-x'), null);
  assert.equal(isHistoryAnalogOpen(null, 'order-a', 'part-x'), false);
});

test('order and product keys are compared separately, not by ambiguous concatenation', () => {
  const selected = toggleHistoryAnalog(null, 'a:b', 'c');
  assert.equal(isHistoryAnalogOpen(selected, 'a', 'b:c'), false);
});

test('closed shop and cancelled order never expose analog actions', () => {
  assert.equal(canOpenHistoryAnalog(false, 'done'), false);
  assert.equal(canOpenHistoryAnalog(true, 'cancelled'), false);
  assert.equal(canOpenHistoryAnalog(true, 'done'), true);
});
