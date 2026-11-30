// P9-02: public advisory only, never dispatch or a promised arrival time.
export type DelayPhase = 'search' | 'arrival';
export type DelayReason = 'availability' | 'distance' | 'road_conditions';
export type DelaySource = 'dispatch_availability' | 'dispatch_distance' | 'verified_road_provider';
export interface DelayObservation {
  orderId: string;
  // Server-owned current attempt/assignment token, not a user-provided value.
  scope: string;
  phase: DelayPhase;
  reason: DelayReason;
  source: DelaySource;
  observedAtMs: number;
  // An explicit causal observation, not merely a candidate count or a long route.
  present: boolean;
}
export interface DelayPolicy {
  maxAgeMs: Readonly<Record<DelaySource, number>>;
}
export type OrderDelayAdvisory =
  | { phase: null; state: 'not_applicable'; reasons: [] }
  | { phase: DelayPhase; state: 'unknown'; reasons: [] }
  | { phase: DelayPhase; state: 'confirmed'; reasons: DelayReason[] };
const reasons = ['availability', 'distance', 'road_conditions'] as const;
const sourceByReason: Readonly<Record<DelayReason, DelaySource>> = {
  availability: 'dispatch_availability',
  distance: 'dispatch_distance',
  road_conditions: 'verified_road_provider',
};
function epoch(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}
export function delayPhase(status: string, service: string): DelayPhase | null {
  if (status === 'searching') return 'search';
  // A phone consultation never has a physical arrival.
  if (service !== 'consult' && (status === 'accepted' || status === 'en_route')) return 'arrival';
  return null;
}
export function projectOrderDelay(input: {
  orderId: string; scope: string; status: string; service: string;
  scopeStartedAtMs: number; nowMs: number;
  policy: DelayPolicy; observations: readonly DelayObservation[];
}): OrderDelayAdvisory {
  const phase = delayPhase(input.status, input.service);
  if (!phase) return { phase: null, state: 'not_applicable', reasons: [] };
  const unknown = (): OrderDelayAdvisory => ({ phase, state: 'unknown', reasons: [] });
  if (!input.orderId || !input.scope || !epoch(input.nowMs) ||
      !epoch(input.scopeStartedAtMs) || input.scopeStartedAtMs > input.nowMs) return unknown();
  const confirmed: DelayReason[] = [];
  for (const reason of reasons) {
    // Availability is a search explanation, not a reason an assigned master is late.
    if (reason === 'availability' && phase !== 'search') continue;
    const source = sourceByReason[reason];
    const maxAge = input.policy.maxAgeMs[source];
    if (!Number.isSafeInteger(maxAge) || maxAge <= 0) continue;
    let latest = -1;
    let positive = false;
    let negative = false;
    for (const row of input.observations) {
      if (row.orderId !== input.orderId || row.scope !== input.scope ||
          row.phase !== phase || row.reason !== reason || row.source !== source ||
          typeof row.present !== 'boolean' || !epoch(row.observedAtMs) ||
          row.observedAtMs < input.scopeStartedAtMs || row.observedAtMs > input.nowMs ||
          input.nowMs - row.observedAtMs > maxAge) continue;
      if (row.observedAtMs < latest) continue;
      if (row.observedAtMs > latest) {
        latest = row.observedAtMs;
        positive = false;
        negative = false;
      }
      if (row.present) positive = true;
      else negative = true;
    }
    // Equally recent conflicting evidence is never published as confirmed.
    if (positive && !negative) confirmed.push(reason);
  }
  return confirmed.length ? { phase, state: 'confirmed', reasons: confirmed } : unknown();
}
