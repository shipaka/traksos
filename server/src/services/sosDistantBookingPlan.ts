import type {Db,Queryable} from '../db/index.ts';
import {conflict} from '../http/router.ts';
import {buildDistantBookingSpan,type DistantBookingSpan} from '../domain/sosDistantBookingPlan.ts';
import type {DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import type {Schedule} from '../domain/schedule.ts';
import {fitsDistantArrivalWindow,type DistantExistingAvailability} from './sosDistantAvailability.ts';
import type {SosDistantExecutionReadiness,DistantExecutionActor} from './sosDistantExecutionReadiness.ts';
import type {DistantExecutionState} from '../domain/sosDistantExecutionReadiness.ts';

export interface DistantBookingPlanner {
  // Independently authorized exact preparation, route, arrival, duration
  // and buffer evidence; read only, in transaction, no network/side effects.
  readVerifiedPlan(q:Queryable,t:DistantOfferTerms):Promise<unknown>;
}
export type DistantBookingPlanResult=
  | {kind:'blocked';reason:DistantExecutionState|'plan_missing_or_changed'|'calendar_conflict'|'schedule_conflict'}
  | {kind:'plan_for_review';span:DistantBookingSpan;checkedAt:string};

export type DistantLockedBookingPlanResult=Exclude<DistantBookingPlanResult,{kind:'plan_for_review'}>|
  {kind:'plan_for_review';span:DistantBookingSpan;checkedAt:string;terms:DistantOfferTerms};

const blocked=(reason:Extract<DistantBookingPlanResult,{kind:'blocked'}>['reason']):Extract<DistantBookingPlanResult,{kind:'blocked'}>=>({kind:'blocked',reason});

/** Internal review only. Never inserts a reservation or changes the order.
 * Existing calendar hides no_performer; do not make a confirmed but invisible
 * reservation or invent a searching/accepted transition to expose it. */
export class SosDistantBookingPlan {
  constructor(private readonly db:Db,private readonly readiness:SosDistantExecutionReadiness,
    private readonly planner:DistantBookingPlanner,private readonly existing:DistantExistingAvailability){}
  async inspect(actor:DistantExecutionActor,orderId:string):Promise<DistantBookingPlanResult>{
    if(this.db.driver!=='pg')throw conflict('distant_unavailable','Раздел недоступен');
    const result=await this.db.tx(q=>this.inspectLocked(q,actor,orderId));
    return result.kind==='blocked'?result:{kind:result.kind,span:result.span,checkedAt:result.checkedAt};
  }
  /** Same transaction only; never expose terms as a booking authorization. */
  async inspectLocked(q:Queryable,actor:DistantExecutionActor,orderId:string):Promise<DistantLockedBookingPlanResult>{
    if(this.db.driver!=='pg')throw conflict('distant_unavailable','Раздел недоступен');
      const proof=await this.readiness.inspectLocked(q,actor,orderId);
      if(proof.state!=='ready_for_review')return blocked(proof.state);
      if(!proof.terms)return blocked('plan_missing_or_changed');
      const t=proof.terms;
      const raw=await this.planner.readVerifiedPlan(q,t);
      const clock=await q.one<{now:Date}>('select clock_timestamp() as now');
      if(!clock)return blocked('plan_missing_or_changed');
      const span=buildDistantBookingSpan(t,raw,new Date(clock.now));
      if(!span)return blocked('plan_missing_or_changed');
      // Serialize with the canonical reservation agreement and immediate
      // acceptance profile lock. Check the entire occupied span, not just
      // the proposed arrival window. Conservative current busy policy.
      const profile=await q.one<{schedule:Schedule|null}>(
        'select schedule from performer_profiles where user_id=$1 for update',[t.performerId]);
      if(!profile||!fitsDistantArrivalWindow(profile.schedule,new Date(span.startsAt),new Date(span.endsAt)))
        return blocked('schedule_conflict');
      if(await this.existing.busyWith(q,t.performerId,t.orderId)||
          await this.existing.hasUpcomingReservation(q,t.performerId))return blocked('calendar_conflict');
      const conflictRow=await q.one(`select 1 from performer_time_reservations
        where status='confirmed' and (order_id=$1 or
          (performer_id=$2 and reserved_span && tstzrange($3::timestamptz,$4::timestamptz,'[)')))
        limit 1`,[t.orderId,t.performerId,span.startsAt,span.endsAt]);
      if(conflictRow)return blocked('calendar_conflict');
      const finalClock=await q.one<{now:Date}>('select clock_timestamp() as now');
      if(!finalClock||!buildDistantBookingSpan(t,raw,new Date(finalClock.now)))
        return blocked('plan_missing_or_changed');
      return {kind:'plan_for_review',span,checkedAt:new Date(finalClock.now).toISOString(),terms:t};
  }
}
