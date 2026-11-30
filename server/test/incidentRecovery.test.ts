import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideIncidentRecovery, type RecoveryInput } from '../src/domain/incidentRecovery.ts';

const input = (overrides: Partial<RecoveryInput> = {}): RecoveryInput => ({
  operation: 'other', outcome: 'failed', failure: 'transient',
  replaySafety: 'verified_idempotent', nowMs: 10000, deadlineMs: 9000,
  retriesCompleted: 0, maxRetries: 4, initialDelayMs: 100, maxDelayMs: 350,
  ...overrides,
});

test('pending before deadline is not an incident, even for money', () => {
  assert.deepEqual(decideIncidentRecovery(input({ operation: 'financial', outcome: 'pending', deadlineMs: 10001 })),
    { action: 'wait', incident: false, reason: 'awaiting_outcome' });
  assert.equal(decideIncidentRecovery(input({ outcome: 'succeeded' })).action, 'none');
});

test('money is never automatically retried, including timeout or reported failure', () => {
  for (const outcome of ['pending', 'failed', 'unknown'] as const)
    assert.deepEqual(decideIncidentRecovery(input({ operation: 'financial', outcome })),
      { action: 'reconcile', incident: true, reason: 'financial_outcome_requires_verification' });
});

test('a timeout is an incident, not proof of failure', () => {
  for (const outcome of ['pending', 'unknown'] as const)
    assert.deepEqual(decideIncidentRecovery(input({ outcome, deadlineMs: 10000 })),
      { action: 'manual_review', incident: true, reason: 'unconfirmed_outcome' });
});

test('only verified idempotent and confirmed transient failures may retry', () => {
  assert.equal(decideIncidentRecovery(input({ replaySafety: 'unverified' })).reason, 'unsafe_replay');
  for (const failure of ['permanent', 'unclassified'] as const)
    assert.equal(decideIncidentRecovery(input({ failure })).reason, 'non_transient_failure');
  assert.equal(decideIncidentRecovery(input()).action, 'schedule_retry');
});

test('exponential delay is capped and retry budget is enforced', () => {
  for (const [retriesCompleted, notBeforeMs] of [[0, 10100], [1, 10200], [2, 10350], [3, 10350]]) {
    assert.deepEqual(decideIncidentRecovery(input({ retriesCompleted })),
      { action: 'schedule_retry', incident: true, reason: 'verified_safe_transient_failure', notBeforeMs });
  }
  assert.equal(decideIncidentRecovery(input({ retriesCompleted: 4 })).reason, 'retry_limit');
  assert.equal(decideIncidentRecovery(input({ maxRetries: 0 })).reason, 'retry_limit');
});

test('invalid or overflowing policy input fails closed', () => {
  for (const overrides of [
    { nowMs: NaN }, { maxRetries: 21 }, { retriesCompleted: -1 },
    { initialDelayMs: 0 }, { maxDelayMs: 99 },
    { nowMs: Number.MAX_SAFE_INTEGER }, { maxRetries: 1.5 },
  ]) {
    assert.deepEqual(decideIncidentRecovery(input(overrides)),
      { action: 'manual_review', incident: true, reason: 'invalid_policy_input' });
  }
});
