export const distantExecutionStates=['awaiting_consent','search_closed','offer_unavailable',
  'quote_changed','payment_unavailable','payment_review_required','booking_review_required','ready_for_review'] as const;
export type DistantExecutionState=typeof distantExecutionStates[number];

export interface DistantExecutionFacts {
  currentSearch:boolean;
  acceptedIntent:boolean;
  validExactOffer:boolean;
  performerEligible:boolean;
  priceCurrent:boolean;
  paymentMethodAllowed:boolean;
  verifiedPaymentCoverage:boolean;
  approvedBookingPolicy:boolean;
}
/** Readiness is an observation at a point in time, not an assignment token,
 * reservation, bank authorization or permission to mutate an order. */
export function distantExecutionState(f:DistantExecutionFacts):DistantExecutionState{
  if(f.currentSearch!==true)return 'search_closed';
  if(f.acceptedIntent!==true)return 'awaiting_consent';
  if(f.validExactOffer!==true||f.performerEligible!==true)return 'offer_unavailable';
  if(f.priceCurrent!==true)return 'quote_changed';
  if(f.paymentMethodAllowed!==true)return 'payment_unavailable';
  if(f.verifiedPaymentCoverage!==true)return 'payment_review_required';
  if(f.approvedBookingPolicy!==true)return 'booking_review_required';
  return 'ready_for_review';
}

export interface CallOutHoldFacts {
  method:string;kind:string;status:string;provider:string;
  providerBound:boolean;amount:number;clientFee:number;total:number;
  cancellationPending:boolean;
}
/** The existing hold is only a local candidate. Even a matching 'held' row
 * does not establish a current provider authorization, expiry or coverage. */
export function localCallOutHoldCovers(h:CallOutHoldFacts,requiredTotal:number){
  const money=(n:number)=>Number.isSafeInteger(n)&&n>=0;
  return h.method==='online'&&h.kind==='call_out'&&h.status==='held'&&
    typeof h.provider==='string'&&h.provider.length>0&&h.providerBound===true&&
    h.cancellationPending===false&&money(h.amount)&&money(h.clientFee)&&money(h.total)&&
    money(requiredTotal)&&h.amount+h.clientFee===h.total&&h.total>=requiredTotal;
}
