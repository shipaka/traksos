/** Internal decision model for a future scheduled release adapter.
 * This module cannot reserve capacity, verify a bank transaction, modify
 * an order, dispatch a call or mark work complete. All evidence must be
 * read again transactionally by the eventual approved release handler. */
export type ScheduledEvidence={
  now:string;
  activationAt:string;
  workStartsAt:string;
  workEndsAt:string;
  reservedUntil:string;
  exactReservation:boolean;
  currentAuthority:boolean;
  currentTerms:boolean;
  verifiedLivePayment:boolean;
  performerBusy:boolean;
  overlappingReservation:boolean;
  releaseEnabled:boolean;
};
export type ActivationBlocker='invalid_interval'|'before_activation'|'late_start'|'slot_expired'|
  'reservation_changed'|'authority_changed'|'terms_changed'|'live_payment_unverified'|'performer_busy'|
  'reservation_overlap'|'release_unavailable';
export type ActivationDecision={state:'waiting'|'review_required'|'eligible';blockers:ActivationBlocker[];mayActivate:boolean};
const time=(s:string)=>{const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString()===s?n:NaN;};
export function scheduledActivationDecision(e:ScheduledEvidence):ActivationDecision{
  const [now,activation,start,end,until]=[e.now,e.activationAt,e.workStartsAt,e.workEndsAt,e.reservedUntil].map(time);
  if(![now,activation,start,end,until].every(Number.isFinite)||!(activation<start&&start<end&&end<until)||until-activation>48*3600000)
    return {state:'review_required',blockers:['invalid_interval'],mayActivate:false};
  const blockers:ActivationBlocker[]=[];
  if(now<activation)blockers.push('before_activation');
  else if(now>=until)blockers.push('slot_expired');
  // Do not automatically start an already late job: review against agreed
  // service time. An expired or late slot never implies work/completion.
  else if(now>=start)blockers.push('late_start');
  if(e.exactReservation!==true)blockers.push('reservation_changed');
  if(e.currentAuthority!==true)blockers.push('authority_changed');
  if(e.currentTerms!==true)blockers.push('terms_changed');
  if(e.verifiedLivePayment!==true)blockers.push('live_payment_unverified');
  if(e.performerBusy!==false)blockers.push('performer_busy');
  if(e.overlappingReservation!==false)blockers.push('reservation_overlap');
  if(e.releaseEnabled!==true)blockers.push('release_unavailable');
  if(now<activation)return {state:'waiting',blockers,mayActivate:false};
  return blockers.length?{state:'review_required',blockers,mayActivate:false}:{state:'eligible',blockers,mayActivate:true};
}
