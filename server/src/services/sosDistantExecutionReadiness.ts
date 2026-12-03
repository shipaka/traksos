import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,notFound} from '../http/router.ts';
import {sha256} from '../util.ts';
import {parseDistantOfferTerms,type DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import {distantExecutionState,localCallOutHoldCovers,type DistantExecutionFacts,type DistantExecutionState} from '../domain/sosDistantExecutionReadiness.ts';
import type {DistantOfferAuthority} from './sosDistantOfferStore.ts';

interface Order {
  id:string;client_id:string;service:string;status:string;is_sos:boolean;
  performer_id:string|null;payment_method:string;
}
interface Hold {
  id:string;method:string;kind:string;status:string;provider:string;
  provider_payment_id:string|null;amount:number|string;client_fee:number|string;total:number|string;
}
export interface DistantExecutionActor {id:string;bearer:string}
export interface DistantLockedReadiness {state:DistantExecutionState;checkedAt:string;terms?:DistantOfferTerms}
export interface DistantExecutionPolicy {
  // Must independently enforce canonical method policy inside the transaction.
  // Local held row, mock payment or user consent alone is not authorization.
  paymentMethodAllowed(q:Queryable,method:string):Promise<boolean>;
  verifyCurrentHold(q:Queryable,t:DistantOfferTerms,hold:Readonly<Hold>):Promise<boolean>;
  verifyBookingPolicy(q:Queryable,t:DistantOfferTerms):Promise<boolean>;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const amount=(v:unknown)=>typeof v==='number'?v:
  typeof v==='string'&&/^\d+$/.test(v)?Number(v):NaN;
const unavailable=()=>conflict('distant_unavailable','Раздел недоступен');
const noSession=()=>new HttpError(401,'unauthorized','Войдите снова');

/** Read-only readiness. No bank IO, order writes, outbox, reservation or
 * payment intent. All adapters must read independent locked evidence and
 * never perform remote calls in this transaction. Actual execution needs
 * a separate approved atomic lifecycle and fresh checks. */
export class SosDistantExecutionReadiness {
  constructor(private readonly db:Db,private readonly authority:DistantOfferAuthority,
    private readonly policy:DistantExecutionPolicy){}
  async inspect(actor:DistantExecutionActor,orderId:string):Promise<{state:DistantExecutionState;checkedAt:string}>{
    if(this.db.driver!=='pg')throw unavailable();
    const result=await this.db.tx(q=>this.inspectLocked(q,actor,orderId));
    return {state:result.state,checkedAt:result.checkedAt};
  }
  /** Internal only. The caller must use the SAME transaction for any further
   * planning; exact terms are never returned by the public readiness route. */
  async inspectLocked(q:Queryable,actor:DistantExecutionActor,orderId:string):Promise<DistantLockedReadiness>{
    if(!uuid.test(orderId))throw bad('validation');
    if(!uuid.test(actor.id)||!/^[A-Za-z0-9_-]{43}$/.test(actor.bearer))throw noSession();
    if(this.db.driver!=='pg')throw unavailable();
      const o=await q.one<Order>(`select id,client_id,service,status,is_sos,performer_id,payment_method
        from orders where id=$1 for update`,[orderId]);
      if(!o)throw notFound();
      if(o.client_id!==actor.id)throw forbidden();
      const session=await q.one(`select 1 from sessions s join users u on u.id=s.user_id
        where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
          and u.status='active' and u.deleted_at is null and u.owner_id is null
          and 'client'=any(u.roles) and not ('driver'=any(u.roles)) for share of s,u`,
        [sha256(actor.bearer),actor.id]);
      if(!session)throw noSession();
      if(await this.authority.enabled(q)!==true)throw unavailable();
      const f:DistantExecutionFacts={currentSearch:false,acceptedIntent:false,validExactOffer:false,
        performerEligible:false,priceCurrent:false,paymentMethodAllowed:false,
        verifiedPaymentCoverage:false,approvedBookingPolicy:false};
      const finish=async()=>{
        const clock=await q.one<{now:Date}>('select clock_timestamp() as now');
        if(!clock)throw unavailable();
        return {state:distantExecutionState(f),checkedAt:new Date(clock.now).toISOString()};
      };
      if(o.status!=='no_performer'||o.is_sos!==true||o.performer_id!==null)return finish();
      const gen=await q.one<{id:string}>(`select id::text as id from order_events where order_id=$1
        and type='no_performer' and id>coalesce((select max(id) from order_events
          where order_id=$1 and type in ('retry','performer_dropped')),0)
        order by id desc limit 1`,[o.id]);
      if(!gen)return finish();
      f.currentSearch=true;
      const decision=await q.one<{terms:unknown;offer_id:string;revision:string;customer_id:string;decided_at:Date|string}>(`
        select v.terms,d.offer_id,d.revision::text as revision,d.customer_id,d.decided_at
        from sos_distant_offer_decisions d join sos_distant_offer_versions v
          on v.order_id=d.order_id and v.search_event_id=d.search_event_id
          and v.offer_id=d.offer_id and v.revision=d.revision
        where d.order_id=$1 and d.search_event_id=$2 and d.decision='accept'`,[o.id,gen.id]);
      if(!decision)return finish();
      f.acceptedIntent=true;
      const parsed=parseDistantOfferTerms(decision.terms);
      if(!parsed.success)return finish();
      const t=parsed.data;
      if(t.orderId!==o.id||t.customerId!==actor.id||decision.customer_id!==actor.id||
        t.service!==o.service||t.searchGeneration!==gen.id||t.offerId!==decision.offer_id||
        String(t.revision)!==decision.revision)return finish();
      const decidedAt=new Date(decision.decided_at).getTime();
      if(!Number.isFinite(decidedAt)||decidedAt<Date.parse(t.offeredAt)||decidedAt>=Date.parse(t.expiresAt))return finish();
      const last=await q.one<{revision:string}>(`select revision::text as revision from sos_distant_offer_versions
        where offer_id=$1 order by revision desc limit 1`,[t.offerId]);
      if(last?.revision!==String(t.revision))return finish();
      const clock=await q.one<{now:Date}>('select clock_timestamp() as now');
      if(!clock||new Date(clock.now).toISOString()>=t.expiresAt)return finish();
      f.validExactOffer=true;
      const evidence=await this.authority.verifyProposal(q,t);
      f.performerEligible=evidence.performerEligible===true;
      f.priceCurrent=evidence.pricingSnapshotCurrent===true;
      if(!f.performerEligible||!f.priceCurrent)return finish();
      // Only the existing online call-out path is considered in this candidate.
      // Cash is retired; invoice and deferred booking require separate policy.
      f.paymentMethodAllowed=o.payment_method==='online'&&
        await this.policy.paymentMethodAllowed(q,o.payment_method)===true;
      if(!f.paymentMethodAllowed)return finish();
      const holds=await q.query<Hold>(`select id,method,kind,status,provider,provider_payment_id,amount,client_fee,total
        from payments where order_id=$1 and kind='call_out' limit 2 for share`,[o.id]);
      if(holds.length!==1)return finish();
      const h=holds[0];
      const pending=await q.one(`select 1 from payment_cancel_intents where order_id=$1
        union select 1 from payment_capture_intents where order_id=$1 limit 1`,[o.id]);
      if(!localCallOutHoldCovers({method:h.method,kind:h.kind,status:h.status,provider:h.provider,
        providerBound:typeof h.provider_payment_id==='string'&&h.provider_payment_id.length>0,
        amount:amount(h.amount),clientFee:amount(h.client_fee),total:amount(h.total),
        cancellationPending:!!pending},t.callOutTotalKopecks))return finish();
      f.verifiedPaymentCoverage=await this.policy.verifyCurrentHold(q,t,h)===true;
      if(!f.verifiedPaymentCoverage)return finish();
      f.approvedBookingPolicy=await this.policy.verifyBookingPolicy(q,t)===true;
      // Do not present a ready review after expiry during the checks.
      const end=await finish();
      if(end.checkedAt>=t.expiresAt)return {state:'offer_unavailable',checkedAt:end.checkedAt};
      return end.state==='ready_for_review'?{...end,terms:t}:end;
  }
}
