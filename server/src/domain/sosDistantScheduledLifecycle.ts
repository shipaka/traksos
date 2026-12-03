import type {DistantOfferTerms} from './sosDistantConsent.ts';
import type {DistantBookingSpan} from './sosDistantBookingPlan.ts';
import {sha256} from '../util.ts';

/** Proposed scheduled-order mapping. Not added to canonical OrderStatus
 * until the coordinated #170/#51 lifecycle has been approved. */
export type ScheduledPhase='scheduled'|'dispatch_due'|'review_required'|'in_progress'|'cancelled'|'completed'|'inconsistent';
export interface ScheduledFacts {
  orderStatus:string;reservationStatus:string;assignedPerformerMatches:boolean;
  startsAt:string;endsAt:string;now:Date;
}
export function scheduledPhase(f:ScheduledFacts):ScheduledPhase{
  const start=Date.parse(f.startsAt),end=Date.parse(f.endsAt),now=f.now.getTime();
  if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(now)||start>=end)return 'inconsistent';
  if(f.orderStatus==='cancelled'&&f.reservationStatus==='cancelled')return 'cancelled';
  if(f.orderStatus==='completed'&&f.reservationStatus==='completed'&&f.assignedPerformerMatches)return 'completed';
  if(f.reservationStatus!=='confirmed'||!f.assignedPerformerMatches)return 'inconsistent';
  if(f.orderStatus==='scheduled')return now>=end?'review_required':now>=start?'dispatch_due':'scheduled';
  if(['accepted','en_route','arrived','working','awaiting_confirmation'].includes(f.orderStatus))
    return 'in_progress';
  return 'inconsistent';
}
export type ScheduledAction='cancel'|'propose_move'|'confirm_move'|'begin_dispatch'|'request_review';
/** No timer automatically assigns, completes or charges. The proposed free
 * pre-dispatch cancellation policy must be routed through canonical cancel. */
export function scheduledActions(phase:ScheduledPhase,side:'owner'|'performer'|'system'):ScheduledAction[]{
  if(phase==='scheduled')return side==='system'?[]:['cancel','propose_move','confirm_move'];
  if(phase==='dispatch_due')return side==='performer'?['cancel','begin_dispatch']:side==='owner'?['cancel']:['request_review'];
  if(phase==='review_required')return side==='system'?['request_review']:['cancel','request_review'];
  return [];
}
export function scheduledPlanDigest(t:DistantOfferTerms,s:DistantBookingSpan){
  return sha256(JSON.stringify([t,{startsAt:s.startsAt,endsAt:s.endsAt,departureAt:s.departureAt,
    arrivalAt:s.arrivalAt,preparationMinutes:s.preparationMinutes,travelMinutes:s.travelMinutes,
    workAndBufferMinutes:s.workAndBufferMinutes}]));
}
/** Exact two-party confirmation of the *whole* future span, not merely
 * the earlier arrival-window intent. Both receipts are independent. */
export interface ScheduledApproval {digest:string;ownerConfirmedAt:string;performerConfirmedAt:string}
export function exactScheduledApproval(raw:unknown,digest:string,terms:DistantOfferTerms,span:DistantBookingSpan,now:Date):raw is ScheduledApproval{
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Number.isFinite(now.getTime()))return false;
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==3||r.digest!==digest)return false;
  const valid=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v&&
    v>=terms.offeredAt&&v<terms.expiresAt&&v<span.startsAt&&v<=now.toISOString();
  return now.toISOString()<terms.expiresAt&&now.toISOString()<span.startsAt&&
    valid(r.ownerConfirmedAt)&&valid(r.performerConfirmedAt);
}

/** Move proposal does not release the original reservation. Only a separately
 * approved, current exact replacement and atomic canonical calendar update
 * may replace it. A rejected/expired/stale proposal preserves the old slot. */
export function scheduledMoveReview(input:{
  phase:ScheduledPhase;currentVersion:number;expectedVersion:number;
  originalStartsAt:string;replacement:DistantBookingSpan;now:Date;
  exactReplacementApproved:boolean;replacementAvailable:boolean;paymentStillValid:boolean;
}):'preserve_original'|'replacement_for_atomic_review'{
  const now=input.now.getTime(),original=Date.parse(input.originalStartsAt);
  const start=Date.parse(input.replacement.startsAt),end=Date.parse(input.replacement.endsAt);
  if(input.phase!=='scheduled'||!Number.isSafeInteger(input.currentVersion)||input.currentVersion<1||
    input.expectedVersion!==input.currentVersion||!Number.isFinite(now)||!Number.isFinite(original)||
    !Number.isFinite(start)||!Number.isFinite(end)||original<=now||start<=now||end<=start||
    end-start>48*3600000||input.exactReplacementApproved!==true||
    input.replacementAvailable!==true||input.paymentStillValid!==true)return 'preserve_original';
  return 'replacement_for_atomic_review';
}
