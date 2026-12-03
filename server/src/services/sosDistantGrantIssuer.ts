import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict} from '../http/router.ts';
import {parseDistantOfferTerms,type DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import {readCanonicalDistantQuote,readApprovedDistantQuote,type CanonicalDistantQuote} from './sosDistantCanonicalQuote.ts';

const unavailable=()=>conflict('distant_unavailable','Предложение недоступно или изменилось');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export interface DistantIssuerAuthority {
  enabled(q:Queryable):Promise<boolean>;
  // Independent policy approval: authenticated operator or authorized planner,
  // current order/generation, exact proposed times, trusted road evidence,
  // exact quote and permitted customer/performer cohort. Fail closed if absent.
  authorizeIssue(q:Queryable,t:DistantOfferTerms,quote:CanonicalDistantQuote):Promise<boolean>;
  authorizeRevocation(q:Queryable,t:DistantOfferTerms):Promise<boolean>;
  lockAvailability(q:Queryable,t:DistantOfferTerms):Promise<boolean>;
}
interface Order {
  id:string;client_id:string;created_by:string;service:string;status:string;
  is_sos:boolean;performer_id:string|null;
}
interface Grant {terms:unknown;revoked_at:Date|string|null}
const same=(a:unknown,b:DistantOfferTerms)=>{
  const p=parseDistantOfferTerms(a);return p.success&&JSON.stringify(p.data)===JSON.stringify(b);
};

/** Internal only: do not expose this service as an arbitrary customer/admin
 * route. The caller must supply independently verified policy authority.
 * Never writes a bid, assignment, reservation, charge or notification. */
export class SosDistantGrantIssuer {
  constructor(private readonly db:Db,private readonly authority:DistantIssuerAuthority){}
  private async tx<T>(fn:(q:Queryable)=>Promise<T>){
    if(this.db.driver!=='pg')throw unavailable();return this.db.tx(fn);
  }
  private async order(q:Queryable,orderId:string){
    const row=await q.one<Order>(`select id,client_id,created_by,service,status,is_sos,performer_id
      from orders where id=$1 for update`,[orderId]);
    if(!row)throw unavailable();return row;
  }
  async issue(raw:unknown,gross:number){
    const parsed=parseDistantOfferTerms(raw);
    if(!parsed.success||!Number.isSafeInteger(gross)||gross<0)throw bad('validation');
    const t=parsed.data;
    return this.tx(async q=>{
      const o=await this.order(q,t.orderId);
      if(await this.authority.enabled(q)!==true||o.status!=='no_performer'||o.is_sos!==true||
        o.performer_id!==null||o.client_id!==t.customerId||o.service!==t.service||
        o.created_by===t.performerId||o.client_id===t.performerId)throw unavailable();
      const event=await q.one<{id:string}>(`select id::text as id from order_events where order_id=$1
        and type='no_performer' and id>coalesce((select max(id) from order_events where order_id=$1
        and type in ('retry','performer_dropped')),0) order by id desc limit 1`,[o.id]);
      if(!event||event.id!==t.searchGeneration)throw unavailable();
      const accepted=await q.one(`select 1 from sos_distant_offer_decisions where order_id=$1
        and search_event_id=$2 and decision='accept'`,[o.id,event.id]);
      if(accepted)throw unavailable();
      // Same order lock as confirmation/withdrawal. Availability adapter
      // takes the existing performer profile lock before quote/settings.
      if(await this.authority.lockAvailability(q,t)!==true)throw unavailable();
      const quote=await readCanonicalDistantQuote(q,t,gross);
      if(!quote||await this.authority.authorizeIssue(q,t,quote)!==true)throw unavailable();
      const now=await q.one<{now:Date}>('select clock_timestamp() as now');
      if(!now)throw unavailable();
      const at=new Date(now.now).toISOString();
      if(t.offeredAt>at||t.expiresAt<=at)throw unavailable();
      const last=await q.one<Grant>(`select terms,revoked_at from sos_distant_performer_grants
        where offer_id=$1 order by revision desc limit 1 for share`,[t.offerId]);
      if(last){
        const p=parseDistantOfferTerms(last.terms);
        if(!p.success||p.data.orderId!==o.id||p.data.performerId!==t.performerId||
          p.data.customerId!==t.customerId||p.data.searchGeneration!==t.searchGeneration)throw unavailable();
        if(same(last.terms,t)&&last.revoked_at===null){
          const stored=await readApprovedDistantQuote(q,t);
          if(!stored||stored.price.performerCallOutKopecks!==gross)throw unavailable();
          return {kind:'issued' as const,replayed:true};
        }
        // New revision must not silently replace a still published proposal.
        // Operator must explicitly revoke the older invitation first.
        if(last.revoked_at===null||p.data.revision+1!==t.revision)throw unavailable();
      }else if(t.revision!==1)throw unavailable();
      const decided=await q.one('select 1 from sos_distant_offer_decisions where offer_id=$1',[t.offerId]);
      if(decided)throw unavailable();
      await q.query(`insert into sos_distant_price_snapshots
        (id,order_id,performer_id,offer_id,revision,gross_call_out_kopecks,terms,compensation)
        values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,
        [t.pricingSnapshotId,o.id,t.performerId,t.offerId,t.revision,gross,JSON.stringify(t),JSON.stringify(quote.compensation)]);
      await q.query(`insert into sos_distant_performer_grants
        (offer_id,revision,order_id,performer_id,terms) values ($1,$2,$3,$4,$5::jsonb)`,
        [t.offerId,t.revision,o.id,t.performerId,JSON.stringify(t)]);
      return {kind:'issued' as const,replayed:false};
    });
  }
  async revoke(orderId:string,offerId:string,revision:number){
    if(!uuid.test(orderId)||!uuid.test(offerId)||!Number.isSafeInteger(revision)||revision<1)throw bad('validation');
    return this.tx(async q=>{
      await this.order(q,orderId);
      const row=await q.one<Grant>(`select terms,revoked_at from sos_distant_performer_grants
        where order_id=$1 and offer_id=$2 and revision=$3 for update`,[orderId,offerId,revision]);
      const p=parseDistantOfferTerms(row?.terms);
      if(!row||!p.success||p.data.orderId!==orderId||p.data.offerId!==offerId||
        p.data.revision!==revision||await this.authority.authorizeRevocation(q,p.data)!==true)throw unavailable();
      if(row.revoked_at!==null)return {kind:'revoked' as const,replayed:true};
      await q.query(`update sos_distant_performer_grants set revoked_at=clock_timestamp()
        where order_id=$1 and offer_id=$2 and revision=$3 and revoked_at is null`,[orderId,offerId,revision]);
      return {kind:'revoked' as const,replayed:false};
    });
  }
}
