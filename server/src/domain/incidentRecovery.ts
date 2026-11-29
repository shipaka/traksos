// #335: conservative recovery decisions. Pure policy; never executes a retry,
// stores provider data, or substitutes for the canonical financial ledger.
// All evidence and retry configuration must come from trusted server adapters.
export interface RecoveryInput {
  operation: 'financial' | 'other';
  outcome: 'pending' | 'succeeded' | 'failed' | 'unknown';
  failure: 'transient' | 'permanent' | 'unclassified';
  replaySafety: 'verified_idempotent' | 'unverified';
  nowMs: number;
  deadlineMs: number;
  retriesCompleted: number;
  maxRetries: number;
  initialDelayMs: number;
  maxDelayMs: number;
}

export type RecoveryDecision =
  | { action: 'wait'; incident: false; reason: 'awaiting_outcome' }
  | { action: 'none'; incident: false; reason: 'confirmed_success' }
  | { action: 'reconcile'; incident: true; reason: 'financial_outcome_requires_verification' }
  | { action: 'manual_review'; incident: true; reason: 'invalid_policy_input' | 'unsafe_replay' | 'non_transient_failure' | 'retry_limit' | 'unconfirmed_outcome' }
  | { action: 'schedule_retry'; incident: true; reason: 'verified_safe_transient_failure'; notBeforeMs: number };

export function decideIncidentRecovery(p: RecoveryInput): RecoveryDecision {
  const safeInt = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (!['financial', 'other'].includes(p.operation) ||
      !['pending', 'succeeded', 'failed', 'unknown'].includes(p.outcome) ||
      !['transient', 'permanent', 'unclassified'].includes(p.failure) ||
      !['verified_idempotent', 'unverified'].includes(p.replaySafety) ||
      ![p.nowMs, p.deadlineMs, p.retriesCompleted, p.maxRetries,
        p.initialDelayMs, p.maxDelayMs].every(safeInt) ||
      p.maxRetries > 20 || p.initialDelayMs < 1 ||
      p.maxDelayMs < p.initialDelayMs ||
      p.maxDelayMs > Number.MAX_SAFE_INTEGER - p.nowMs) {
    return { action: 'manual_review', incident: true, reason: 'invalid_policy_input' };
  }
  if (p.outcome === 'succeeded')
    return { action: 'none', incident: false, reason: 'confirmed_success' };
  if (p.outcome === 'pending' && p.nowMs < p.deadlineMs)
    return { action: 'wait', incident: false, reason: 'awaiting_outcome' };

  // For this foundation, even a reported financial failure goes to the
  // existing reconciliation workflow. No financial operation is retried here.
  if (p.operation === 'financial')
    return { action: 'reconcile', incident: true, reason: 'financial_outcome_requires_verification' };
  if (p.replaySafety !== 'verified_idempotent')
    return { action: 'manual_review', incident: true, reason: 'unsafe_replay' };
  // A timeout is not proof of failure, and an unknown result is not a transient
  // error. A trusted adapter must resolve the outcome before scheduling replay.
  if (p.outcome !== 'failed')
    return { action: 'manual_review', incident: true, reason: 'unconfirmed_outcome' };
  if (p.failure !== 'transient')
    return { action: 'manual_review', incident: true, reason: 'non_transient_failure' };
  if (p.retriesCompleted >= p.maxRetries)
    return { action: 'manual_review', incident: true, reason: 'retry_limit' };

  const delay = Math.min(p.maxDelayMs, p.initialDelayMs * 2 ** p.retriesCompleted);
  return { action: 'schedule_retry', incident: true, reason: 'verified_safe_transient_failure',
    notBeforeMs: p.nowMs + delay };
}
