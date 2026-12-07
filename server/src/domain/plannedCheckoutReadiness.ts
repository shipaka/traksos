/** Preflight is deliberately not checkout: the platform has no approved
 * live acquiring or scheduled order lifecycle yet. Never turn a green
 * preliminary negotiation into payment authority or a reserved slot. */
export type CheckoutBlocker='price_review_required'|'confirmed_overlap'|'active_job'|'offers_missing'|'owner_terms_required'|'performer_terms_required'|'financial_consent_required'|'live_payment_unavailable'|'scheduled_checkout_unreleased';
export function plannedCheckoutBlockers(input:{reviewed:boolean;capacity:{overlap:boolean;activeJob:boolean};
  terms:{published:boolean;ownerAccepted:boolean;performerAccepted:boolean}}):CheckoutBlocker[]{
  const out:CheckoutBlocker[]=[];
  if(!input.reviewed)out.push('price_review_required');
  if(input.capacity.overlap)out.push('confirmed_overlap');
  if(input.capacity.activeJob)out.push('active_job');
  if(!input.terms.published)out.push('offers_missing');
  if(!input.terms.ownerAccepted)out.push('owner_terms_required');
  if(!input.terms.performerAccepted)out.push('performer_terms_required');
  out.push('financial_consent_required','live_payment_unavailable','scheduled_checkout_unreleased');
  return out;
}
