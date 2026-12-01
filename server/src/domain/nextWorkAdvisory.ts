/** P12-10: advisory only, using an already authorized dispatch snapshot.
 * This module never discovers orders, creates offers, accepts work or sends alerts.
 * The caller must re-read all evidence under the canonical authority/dispatch locks
 * and atomically reserve the dedup key with the existing notification inbox.
 */
export interface CompletionEvidence {
  orderId: string;
  performerId: string;
  status: string;
  completedAtMs: number;
}
export interface CurrentPerformer {
  id: string;
  active: boolean;
  optedIn: boolean;
  lineStatus: string;
  paused: boolean;
  busy: boolean;
  hasConflictingReservation: boolean;
}
export interface AuthorizedOffer {
  orderId: string;
  offerId: string;
  performerId: string;
  orderStatus: string;
  offerStatus: 'available' | 'unavailable';
  /** Canonical live eligibility: specialization, vehicle, region, account,
   * exclusions, schedule, capacity and any service-specific restrictions. */
  eligible: boolean;
  validUntilMs: number;
  /** True if normal dispatch has already notified this recipient. */
  alreadyNotified: boolean;
}
export interface NextWorkSnapshot {
  /** All evidence belongs to a single freshly checked server snapshot. */
  observedAtMs: number;
  completion: CompletionEvidence;
  performer: CurrentPerformer;
  offers: readonly AuthorizedOffer[];
}
export interface NextWorkPolicy {
  enabled: boolean;
  maxSnapshotAgeMs: number;
  completionWindowMs: number;
}
export type NextWorkDecision =
  | { kind: 'skip'; reason: 'disabled'|'invalid'|'stale'|'completion'|'availability'|'no_offer' }
  | { kind: 'advisory'; performerId: string; orderId: string; offerId: string; dedupKey: string };

const validId = (id: string) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const validTime = (n: number) => Number.isSafeInteger(n) && n >= 0;
const validDuration = (n: number) => Number.isSafeInteger(n) && n > 0;
const skip = (reason: Extract<NextWorkDecision,{kind:'skip'}>['reason']): NextWorkDecision => ({kind:'skip',reason});

/** At most one recommendation. No private customer details in the result.
 * An existing offer is never re-ranked; preserve canonical order of candidates.
 * Stable key is scoped to the recipient and exact offer, not the completion,
 * so repeated completion events cannot generate another reminder for that offer.
 */
export function decideNextWorkAdvisory(
  snapshot: NextWorkSnapshot, policy: NextWorkPolicy, nowMs: number,
): NextWorkDecision {
  if (policy.enabled !== true) return skip('disabled');
  if (!validTime(nowMs) || !validTime(snapshot.observedAtMs) ||
      !validDuration(policy.maxSnapshotAgeMs) || !validDuration(policy.completionWindowMs) ||
      snapshot.offers.length > 100) return skip('invalid');
  if (snapshot.observedAtMs > nowMs || nowMs - snapshot.observedAtMs > policy.maxSnapshotAgeMs)
    return skip('stale');
  const {completion:c, performer:p} = snapshot;
  if (!validId(p.id) || !validId(c.orderId) || c.performerId !== p.id ||
      c.status !== 'completed' || !validTime(c.completedAtMs) ||
      c.completedAtMs > snapshot.observedAtMs || nowMs - c.completedAtMs > policy.completionWindowMs)
    return skip('completion');
  if (p.active !== true || p.optedIn !== true || p.lineStatus !== 'online' ||
      p.paused !== false || p.busy !== false || p.hasConflictingReservation !== false)
    return skip('availability');
  // Reject ambiguous duplicates before selecting, including conflicting evidence.
  const offerIds = new Set<string>();
  for (const o of snapshot.offers) {
    if (!validId(o.offerId) || !validId(o.orderId) || !validId(o.performerId) ||
        offerIds.has(o.offerId)) return skip('invalid');
    offerIds.add(o.offerId);
  }
  for (const o of snapshot.offers) {
    if (o.performerId !== p.id || o.orderId === c.orderId ||
        o.orderStatus !== 'searching' || o.offerStatus !== 'available' ||
        o.eligible !== true || o.alreadyNotified !== false ||
        !validTime(o.validUntilMs) || o.validUntilMs <= nowMs) continue;
    return {kind:'advisory', performerId:p.id, orderId:o.orderId, offerId:o.offerId,
      dedupKey:'next-work:v1:'+p.id+':'+o.offerId};
  }
  return skip('no_offer');
}
