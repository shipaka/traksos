import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuthAdmission } from '../src/realtime/authAdmission.ts';

test('admission capacity is bounded and does not enqueue callers', () => {
  const gate = createAuthAdmission(2);
  const a = gate.tryAcquire();
  const b = gate.tryAcquire();
  assert.ok(a && b);
  assert.equal(gate.tryAcquire(), null);
  a();
  const c = gate.tryAcquire();
  assert.ok(c);
  assert.equal(gate.tryAcquire(), null);
  b(); c();
});

test('release is idempotent and cannot accidentally expand capacity', () => {
  const gate = createAuthAdmission(1);
  const a = gate.tryAcquire();
  assert.ok(a);
  a(); a();
  const b = gate.tryAcquire();
  assert.ok(b);
  a();
  assert.equal(gate.tryAcquire(), null);
  b();
});

test('invalid admission capacities fail at construction', () => {
  for (const value of [0, -1, 0.5, NaN, Infinity, 1025])
    assert.throws(() => createAuthAdmission(value), RangeError);
});
