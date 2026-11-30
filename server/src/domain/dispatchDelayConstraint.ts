import { rankCandidates, type Candidate, type DispatchOrder, type RankOptions, type Ranked } from './dispatch.ts';
import type { DelayObservation } from './orderDelayEvidence.ts';

export type SearchConstraint = 'availability' | 'distance';
const allowed = (v: unknown): v is SearchConstraint => v === 'availability' || v === 'distance';
const positiveMs = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

// Reuse the exact selection function on the exact input snapshot. Only the
// explanatory counterfactual changes a filter; its results NEVER go to dispatch.
export function emptyWaveConstraints(order: DispatchOrder, list: Candidate[],
  options: RankOptions, actual: readonly Ranked[]): SearchConstraint[] {
  if (actual.length || !options.now || !Number.isFinite(options.now.getTime()) ||
      !Number.isFinite(options.radiusKm) || options.radiusKm <= 0 ||
      !Number.isSafeInteger(options.maxCandidates) || options.maxCandidates <= 0 ||
      !list.length || order.service === 'consult') return [];
  const proofOptions = { ...options, maxCandidates: list.length };
  // Recheck actual emptiness; the caller must supply identical input.
  if (rankCandidates(order, list, proofOptions).length) return [];
  const reasons: SearchConstraint[] = [];
  const relaxed = list.map(c => {
    const unavailable = c.paused === true || c.extras?.vacation === true ||
      ['offline','busy','on_job'].includes(c.line_status);
    // Keep schedule, specialization, brand, verification, debt, blocklists,
    // cargo and geographic filters. Do not repair unknown statuses.
    if (!unavailable || !['online','on_call','offline','busy','on_job'].includes(c.line_status)) return c;
    return { ...c, paused: false, line_status: 'online',
      extras: c.extras ? { ...c.extras, vacation: false } : c.extras };
  });
  if (rankCandidates(order, relaxed, proofOptions).some(c => c.distanceKm !== null)) reasons.push('availability');
  if (rankCandidates(order, list, { ...proofOptions, radiusKm: Infinity }).some(c => c.distanceKm !== null))
    reasons.push('distance');
  return reasons;
}
export interface WaveEvidence {
  attemptStartedAtMs: number;
  observedAtMs: number;
  untilMs: number;
  wave: number;
  reasons: SearchConstraint[];
}
export function readWaveEvidence(data: unknown, current: {
  orderId: string; attemptStartedAtMs: number; nowMs: number; untilMs: number;
  wave: number; activeInvitations: boolean;
}): { observations: DelayObservation[]; validForMs: number; maxAgeMs: number } | null {
  if (!data || typeof data !== 'object' || Array.isArray(data) || current.activeInvitations ||
      !positiveMs(current.attemptStartedAtMs) || !positiveMs(current.nowMs) ||
      !positiveMs(current.untilMs) || current.nowMs >= current.untilMs) return null;
  const event = data as Record<string, unknown>;
  if (event.candidates !== 0 || event.wave !== current.wave || !positiveMs(current.wave)) return null;
  const raw = event.delayConstraint;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const x = raw as Record<string, unknown>;
  if (x.attemptStartedAtMs !== current.attemptStartedAtMs || x.untilMs !== current.untilMs ||
      x.wave !== current.wave || !positiveMs(x.observedAtMs) ||
      x.observedAtMs < current.attemptStartedAtMs || x.observedAtMs > current.nowMs ||
      !Array.isArray(x.reasons) || x.reasons.length < 1 || x.reasons.length > 2 ||
      !x.reasons.every(allowed) || new Set(x.reasons).size !== x.reasons.length) return null;
  // 900 seconds is the existing validated maximum progressive wave duration,
  // not a new business threshold. Evidence cannot outlive this exact wave.
  const maxAgeMs = current.untilMs - x.observedAtMs;
  if (maxAgeMs <= 0 || maxAgeMs > 900_000) return null;
  const observedAtMs = x.observedAtMs;
  const scope = current.orderId + ':search:' + current.attemptStartedAtMs;
  const observations: DelayObservation[] = (x.reasons as SearchConstraint[]).map(reason => ({
    orderId: current.orderId, scope, phase: 'search', reason,
    source: reason === 'availability' ? 'dispatch_availability' : 'dispatch_distance',
    observedAtMs, present: true,
  }));
  return { observations, validForMs: current.untilMs-current.nowMs, maxAgeMs };
}
