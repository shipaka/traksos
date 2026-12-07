// #340: internal policy only. The trusted adapter must scope evidence to one
// performer and deliver current adjudicated causes (not raw complaints or
// public ratings), including active safety referrals and appeal decisions.
// No ranking, payment, public score or eligibility mutation is performed here.
export type ReliabilityCause = {
  causeId: string;
  occurredAtMs: number;
  decidedAtMs: number;
  decision: 'confirmed' | 'pending' | 'appealed' | 'reversed';
  severity: 'ordinary' | 'serious' | 'safety';
  performerAtFault: boolean;
};
export type ReliabilityPolicy = {
  observationMs: number;
  demotionMs: number;
  minimumDistinctCauses: number;
  minimumObservedJobs: number;
};
export type ReliabilityResult =
  | { status: 'unknown'; reason: 'invalid_policy' | 'incomplete_evidence' | 'invalid_evidence' | 'conflicting_cause' }
  | { status: 'manual_safety_review'; causeIds: string[] }
  | { status: 'insufficient_sample' | 'normal' | 'demotion_candidate'; seriousCauses: number; observedJobs: number; causeIds: string[] };

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const instant = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const same = (a: ReliabilityCause, b: ReliabilityCause) => a.occurredAtMs === b.occurredAtMs &&
  a.decidedAtMs === b.decidedAtMs && a.decision === b.decision && a.severity === b.severity &&
  a.performerAtFault === b.performerAtFault;

export function assessPerformerReliability(input: {
  nowMs: number;
  policy: ReliabilityPolicy | null;
  completeEvidence: boolean;
  observedJobs: number;
  causes: readonly ReliabilityCause[];
}): ReliabilityResult {
  const p = input.policy;
  if (!p || !positive(p.observationMs) || !positive(p.demotionMs) ||
      !positive(p.minimumDistinctCauses) || p.minimumDistinctCauses < 2 ||
      !positive(p.minimumObservedJobs))
    return { status: 'unknown', reason: 'invalid_policy' };
  if (!instant(input.nowMs) || !instant(input.observedJobs) || !Array.isArray(input.causes))
    return { status: 'unknown', reason: 'invalid_evidence' };
  if (input.completeEvidence !== true) return { status: 'unknown', reason: 'incomplete_evidence' };
  const unique = new Map<string, ReliabilityCause>();
  for (const c of input.causes) {
    if (!c || typeof c.causeId !== 'string' || !c.causeId || c.causeId !== c.causeId.trim() ||
        !instant(c.occurredAtMs) || !instant(c.decidedAtMs) ||
        c.occurredAtMs > c.decidedAtMs || c.decidedAtMs > input.nowMs ||
        !['confirmed','pending','appealed','reversed'].includes(c.decision) ||
        !['ordinary','serious','safety'].includes(c.severity) || typeof c.performerAtFault !== 'boolean')
      return { status: 'unknown', reason: 'invalid_evidence' };
    const old = unique.get(c.causeId);
    if (old && !same(old, c)) return { status: 'unknown', reason: 'conflicting_cause' };
    unique.set(c.causeId, c);
  }
  const confirmed = [...unique.values()].filter(c => c.decision === 'confirmed' && c.performerAtFault);
  // An unresolved confirmed safety referral cannot silently expire with the
  // ordinary observation window; its clearance needs an authorized decision.
  const safety = confirmed.filter(c => c.severity === 'safety').map(c => c.causeId).sort();
  if (safety.length) return { status: 'manual_safety_review', causeIds: safety };
  const serious = confirmed.filter(c => c.severity === 'serious' && input.nowMs - c.occurredAtMs < p.observationMs);
  const causeIds = serious.map(c => c.causeId).sort();
  const evidence = { seriousCauses: serious.length, observedJobs: input.observedJobs, causeIds };
  if (input.observedJobs < p.minimumObservedJobs) return { status: 'insufficient_sample', ...evidence };
  const active = serious.some(c => input.nowMs - c.decidedAtMs < p.demotionMs);
  return { status: serious.length >= p.minimumDistinctCauses && active ? 'demotion_candidate' : 'normal', ...evidence };
}
