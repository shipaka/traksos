import { z } from 'zod';
import type { OrderStatus } from './orderState.ts';

const id = z.string().uuid();
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const amount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const instant = z.string().datetime({ precision: 3 }).refine(v => {
  const ms = Date.parse(v);
  return Number.isFinite(ms) && new Date(ms).toISOString() === v;
});
const distantService = z.enum(['electric','air','autonomy','tyre','hydraulics','diag','tow']);
const generation = z.string().regex(/^[1-9][0-9]{0,18}$/);

// The trusted pricing adapter must supply the entire payable call-out amount,
// including any applicable platform fees. No tariff or fee is calculated here.
const termsSchema = z.object({
  offerId: id, orderId: id, customerId: id, performerId: id,
  searchGeneration: generation, revision: version, service: distantService,
  pricingSnapshotId: id, callOutTotalKopecks: amount, currency: z.literal('RUB'),
  offeredAt: instant, expiresAt: instant,
  arrivalFrom: instant, arrivalTo: instant,
  roadEtaMinutes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
}).strict().refine(v =>
  v.offeredAt < v.expiresAt && v.expiresAt <= v.arrivalFrom &&
  v.arrivalFrom < v.arrivalTo && v.customerId !== v.performerId);

export type DistantOfferTerms = z.infer<typeof termsSchema>;
export const parseDistantOfferTerms = (value: unknown) => termsSchema.safeParse(value);

const decisionSchema = z.object({
  // Exact displayed terms must be echoed, not merely an offer ID.
  terms: termsSchema,
  decision: z.enum(['accept', 'decline']),
  explicitlyConfirmed: z.literal(true),
}).strict();

export const parseDistantDecision = (value: unknown) => decisionSchema.safeParse(value);

export interface DistantConsentContext {
  orderId: string;
  customerId: string;
  orderStatus: OrderStatus;
  service: string;
  isSos: boolean;
  // Must come from the current no_performer event, not the client payload.
  searchGeneration: string;
  // Must be checked live by the caller inside the eventual write transaction.
  customerMayDecide: boolean;
  performerEligible: boolean;
  // An approved pricing snapshot and current proposal must be independently read.
  pricingSnapshotCurrent: boolean;
  featureEnabled: boolean;
  now: Date;
}

export type DistantConsentResult =
  | { kind: 'accepted_intent' | 'declined_intent'; terms: DistantOfferTerms; decidedAt: string }
  | { kind: 'rejected'; reason: 'invalid' | 'disabled' | 'not_authorized' | 'search_changed' |
      'offer_changed' | 'expired' | 'unavailable' | 'pricing_changed' };

/**
 * An isolated intent validator, NOT a reservation or payment authorization.
 * Caller must read trusted terms from durable storage, resolve live ACL and
 * pricing, and compare-and-set the current order/search/offer revision.
 * A returned intent must never itself dispatch, charge, assign or change status.
 */
export function evaluateDistantConsent(
  context: DistantConsentContext, current: unknown, submitted: unknown,
): DistantConsentResult {
  const reject = (reason: Extract<DistantConsentResult, {kind:'rejected'}>['reason']): DistantConsentResult =>
    ({kind:'rejected', reason});
  const stored = termsSchema.safeParse(current);
  const input = decisionSchema.safeParse(submitted);
  if (!stored.success || !input.success || !(context.now instanceof Date) ||
      !Number.isFinite(context.now.getTime())) return reject('invalid');
  if (context.featureEnabled !== true) return reject('disabled');
  const offer = stored.data;
  if (context.customerMayDecide !== true || context.customerId !== offer.customerId)
    return reject('not_authorized');
  if (context.orderId !== offer.orderId || context.orderStatus !== 'no_performer' ||
      context.isSos !== true || context.service !== offer.service ||
      context.searchGeneration !== offer.searchGeneration) return reject('search_changed');
  // Schema emits the same fixed property order for both strict objects.
  // Equality is over all disclosed terms, including null ETA and time window.
  if (JSON.stringify(offer) !== JSON.stringify(input.data.terms)) return reject('offer_changed');
  const now = context.now.toISOString();
  if (now < offer.offeredAt || now >= offer.expiresAt || now >= offer.arrivalFrom)
    return reject('expired');
  if (input.data.decision === 'accept') {
    if (context.performerEligible !== true) return reject('unavailable');
    if (context.pricingSnapshotCurrent !== true) return reject('pricing_changed');
  }
  return {kind:input.data.decision === 'accept' ? 'accepted_intent' : 'declined_intent',
    terms:offer, decidedAt:now};
}
