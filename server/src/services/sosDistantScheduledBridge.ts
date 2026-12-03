import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError} from '../http/router.ts';
import {sha256} from '../util.ts';
import type {DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import type {DistantBookingSpan} from '../domain/sosDistantBookingPlan.ts';
import {scheduledPlanDigest,exactScheduledApproval} from '../domain/sosDistantScheduledLifecycle.ts';
import type {SosDistantBookingPlan} from './sosDistantBookingPlan.ts';
import type {DistantExecutionActor} from './sosDistantExecutionReadiness.ts';

interface Order {id:string;client_id:string;performer_id:string|null;status:string}
interface Reservation {id:string;status:string;performer_id:string;client_id:string;order_id:string;sos_distant_plan_digest:string}
export interface ScheduledBridgeAuthority {
  /** Mandatory independent release gate: actual scheduled order status,
   * cancel/retry/dispatch/ACL/calendar integration and schema verified. */
  enabled(q:Queryable):Promise<boolean>;
  readExactApprovals(q:Queryable,t:DistantOfferTerms,s:DistantBookingSpan,digest:string):Promise<unknown>;
  /** Only the reviewed canonical lifecycle implementation may write the
   * scheduled order. SAME transaction; no bank/network or notification IO.
   * Do not fabricate an accepted/searching/on_job transition. */
  linkScheduledOrder(q:Queryable,t:DistantOfferTerms,s:DistantBookingSpan,reservationId:string):Promise<void>;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unavailable=()=>conflict('distant_booking_unavailable','Запись недоступна или условия изменились');

/** Candidate writer, intentionally not composed or mounted. Cannot create a
 * confirmed reservation unless the same transaction actually links the real
 * order through the approved future lifecycle. Failure rolls back both. */
export class SosDistantScheduledBridge {
  constructor(private readonly db:Db,private readonly plan:SosDistantBookingPlan,
    private readonly authority:ScheduledBridgeAuthority){}
  async confirm(actor:DistantExecutionActor,orderId:string,digest:string){
    if(!uuid.test(orderId)||!/^[0-9a-f]{64}$/.test(digest))throw bad('validation');
    if(!uuid.test(actor.id)||!/^[A-Za-z0-9_-]{43}$/.test(actor.bearer))throw new HttpError(401,'unauthorized');
    if(this.db.driver!=='pg'||process.env.NODE_ENV==='production')throw unavailable();
    return this.db.tx(async q=>{
      const o=await q.one<Order>('select id,client_id,performer_id,status from orders where id=$1 for update',[orderId]);
      if(!o||o.client_id!==actor.id)throw forbidden();
      const session=await q.one(`select 1 from sessions s join users u on u.id=s.user_id
        where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null and u.owner_id is null
        and 'client'=any(u.roles) and not ('driver'=any(u.roles)) for share of s,u`,[sha256(actor.bearer),actor.id]);
      if(!session)throw new HttpError(401,'unauthorized');
      if(await this.authority.enabled(q)!==true)throw unavailable();
      const prior=await q.one<Reservation>(`select id,status,performer_id,client_id,order_id,sos_distant_plan_digest
        from performer_time_reservations where order_id=$1 and sos_distant_plan_digest=$2 for share`,[orderId,digest]);
      if(prior){
        if(prior.client_id!==actor.id||prior.order_id!==orderId||prior.performer_id!==o.performer_id||
          prior.status!=='confirmed'||o.status!=='scheduled')throw unavailable();
        return {kind:'scheduled' as const,reservationId:prior.id,replayed:true};
      }
      if(o.status!=='no_performer'||o.performer_id!==null)throw unavailable();
      const plan=await this.plan.inspectLocked(q,actor,orderId);
      if(plan.kind!=='plan_for_review')throw unavailable();
      const {terms:t,span:s}=plan;
      if(t.orderId!==orderId||t.customerId!==actor.id||scheduledPlanDigest(t,s)!==digest)throw unavailable();
      const approval=await this.authority.readExactApprovals(q,t,s,digest);
      const clock=await q.one<{now:Date}>('select clock_timestamp() as now');
      if(!clock||!exactScheduledApproval(approval,digest,t,s,new Date(clock.now)))throw unavailable();
      const now=new Date(clock.now).toISOString();
      const row=await q.one<{id:string}>(`insert into performer_time_reservations
        (order_id,client_id,performer_id,starts_at,ends_at,requested_starts_at,requested_ends_at,
         status,agreement_version,request_key,selected_by,selected_at,decided_by,decision_at,
         sos_distant_offer_id,sos_distant_offer_revision,sos_distant_plan_digest)
        values ($1,$2,$3,$4,$5,$4,$5,'confirmed',1,$6,$3,$7,$2,$8,$9,$10,$11)
        returning id`,[orderId,t.customerId,t.performerId,s.startsAt,s.endsAt,
          'sos-distant-'+digest,approval.performerConfirmedAt,approval.ownerConfirmedAt,t.offerId,t.revision,digest]);
      if(!row)throw unavailable();
      await this.authority.linkScheduledOrder(q,t,s,row.id);
      const linked=await q.one<Order>('select id,client_id,performer_id,status from orders where id=$1',[orderId]);
      if(!linked||linked.id!==orderId||linked.client_id!==actor.id||linked.performer_id!==t.performerId||
        linked.status!=='scheduled')throw unavailable();
      // Confirm a durable matching calendar row survives the canonical adapter.
      const saved=await q.one<Reservation>(`select id,status,performer_id,client_id,order_id,sos_distant_plan_digest
        from performer_time_reservations where id=$1 and starts_at=$2 and ends_at=$3
          and sos_distant_offer_id=$4 and sos_distant_offer_revision=$5`,[row.id,s.startsAt,s.endsAt,t.offerId,t.revision]);
      if(!saved||saved.status!=='confirmed'||saved.performer_id!==t.performerId||
        saved.client_id!==actor.id||saved.order_id!==orderId||saved.sos_distant_plan_digest!==digest)throw unavailable();
      const endClock=await q.one<{now:Date}>('select clock_timestamp() as now');
      if(!endClock||!exactScheduledApproval(approval,digest,t,s,new Date(endClock.now)))throw unavailable();
      await q.query(`insert into performer_time_reservation_events
        (reservation_id,actor_id,event_type,before_status,after_status,details)
        values ($1,$2,'sos_scheduled_confirmed',null,'confirmed',$3::jsonb)`,
        [row.id,actor.id,JSON.stringify({orderId,offerId:t.offerId,revision:t.revision,digest,confirmedAt:now})]);
      return {kind:'scheduled' as const,reservationId:row.id,replayed:false};
    });
  }
}
