import type {Db, Queryable} from '../db/index.ts';
import {bad, conflict, forbidden, notFound} from '../http/router.ts';
import type {OrderStatus} from '../domain/orderState.ts';
import {evaluateDistantConsent, parseDistantDecision, parseDistantOfferTerms,
  type DistantOfferTerms} from '../domain/sosDistantConsent.ts';

interface OrderRow {
  id:string; client_id:string; performer_id:string|null;
  status:OrderStatus; service:string; is_sos:boolean;
}
interface VersionRow {terms:unknown}
interface DecisionRow {decision:'accept'|'decline'; revision:string; decided_at:Date|string}
interface GateResult {performerEligible:boolean; pricingSnapshotCurrent:boolean}

/** Mandatory independently implemented, transaction-local adapters.
 * No external network or financial side effects inside these callbacks.
 * Implementations must lock relevant mutable evidence until commit. Publishing
 * requires recorded performer consent to these exact terms, not online status.
 * The feature remains off without a real approved adapter. */
export interface DistantOfferAuthority {
  enabled(q:Queryable):Promise<boolean>;
  verifyProposal(q:Queryable, terms:DistantOfferTerms):Promise<GateResult>;
}
const reject = () => conflict('distant_unavailable','Предложение недоступно или изменилось');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validId(id:string){if(typeof id!=='string'||!uuid.test(id))throw bad('validation');}
function termsOf(value:unknown){
  const parsed=parseDistantOfferTerms(value);
  if(!parsed.success)throw bad('validation','Проверьте условия предложения');
  return parsed.data;
}
function same(a:DistantOfferTerms,b:DistantOfferTerms){return JSON.stringify(a)===JSON.stringify(b);}

export class SosDistantOfferStore {
  constructor(private readonly db:Db, private readonly authority:DistantOfferAuthority){}
  private async lockOrder(q:Queryable, orderId:string){
    validId(orderId);
    const order=await q.one<OrderRow>(
      'select id,client_id,performer_id,status,service,is_sos from orders where id=$1 for update',[orderId]);
    if(!order)throw notFound();
    return order;
  }
  // Deliberately owner-only for this candidate: no delegated financial decision
  // until the existing fleet approval/limit policy is integrated.
  private async owner(q:Queryable,order:OrderRow,actorId:string){
    validId(actorId);
    if(actorId!==order.client_id)throw forbidden();
    const row=await q.one(
      `select id from users where id=$1 and status='active' and deleted_at is null
         and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles))
         for share`,[actorId]);
    if(!row)throw forbidden();
  }
  private async generation(q:Queryable,order:OrderRow){
    if(order.status!=='no_performer'||order.is_sos!==true||order.performer_id!==null)throw reject();
    const event=await q.one<{id:string}>(
      `select id::text as id from order_events where order_id=$1
        and type='no_performer' and id>coalesce((select max(id) from order_events
          where order_id=$1 and type in ('retry','performer_dropped')),0)
        order by id desc limit 1`,[order.id]);
    if(!event)throw reject();
    return event.id;
  }
  private async now(q:Queryable){
    const row=await q.one<{now:Date|string}>('select clock_timestamp() as now');
    if(!row)throw Error('Missing database clock');
    const now=new Date(row.now);
    if(!Number.isFinite(now.getTime()))throw Error('Invalid database clock');
    return now;
  }
  private async enabled(q:Queryable){
    if(await this.authority.enabled(q)!==true)throw reject();
  }
  private async transaction<T>(fn:(q:Queryable)=>Promise<T>){
    if(this.db.driver!=='pg')throw reject();
    return this.db.tx(fn);
  }
  private async accepted(q:Queryable,orderId:string,generation:string){
    return q.one(`select offer_id from sos_distant_offer_decisions
       where order_id=$1 and search_event_id=$2 and decision='accept'`,[orderId,generation]);
  }
  private async latest(q:Queryable,offerId:string){
    const row=await q.one<VersionRow>(`select terms from sos_distant_offer_versions
      where offer_id=$1 order by revision desc limit 1`,[offerId]);
    return row?termsOf(row.terms):null;
  }
  private async decision(q:Queryable,offerId:string){
    return q.one<DecisionRow>(`select decision,revision::text as revision,decided_at
      from sos_distant_offer_decisions where offer_id=$1`,[offerId]);
  }

  /** Internal publish only; the adapter attests exact durable performer consent. */
  async publish(raw:unknown){
    const terms=termsOf(raw);
    return this.transaction(async q=>this.publishLocked(q,await this.lockOrder(q,terms.orderId),terms));
  }

  /** Internal bridge for the authenticated grant service. The resolver MUST
   * read a locked independently issued grant and bind the actual session.
   * Receipt + published revision are atomic; failed price/availability or
   * revision checks roll both back. Not a generic public publishing method. */
  async publishConfirmed(orderId:string,actorId:string,
    resolve:(q:Queryable)=>Promise<DistantOfferTerms>){
    return this.transaction(async q=>{
      const order=await this.lockOrder(q,orderId);
      const terms=termsOf(await resolve(q));
      if(terms.orderId!==orderId||terms.performerId!==actorId)throw forbidden();
      const existing=await q.one<{terms:unknown}>(`select terms from sos_distant_performer_consents
        where offer_id=$1 and revision=$2 and order_id=$3 and performer_id=$4 for share`,
        [terms.offerId,terms.revision,orderId,actorId]);
      if(existing){
        if(!same(termsOf(existing.terms),terms))throw reject();
      }else{
        await q.query(`insert into sos_distant_performer_consents
          (offer_id,revision,order_id,performer_id,terms,consented_at)
          values ($1,$2,$3,$4,$5::jsonb,clock_timestamp())`,
          [terms.offerId,terms.revision,orderId,actorId,JSON.stringify(terms)]);
      }
      return this.publishLocked(q,order,terms);
    });
  }

  private async publishLocked(q:Queryable,order:OrderRow,terms:DistantOfferTerms){
    await this.owner(q,order,terms.customerId);
    await this.enabled(q);
    const gen=await this.generation(q,order);
    if(order.id!==terms.orderId||gen!==terms.searchGeneration||order.service!==terms.service)throw reject();
    if(await this.accepted(q,order.id,gen))throw reject();
    const last=await this.latest(q,terms.offerId);
    if(last&&(last.orderId!==terms.orderId||last.customerId!==terms.customerId||
        last.performerId!==terms.performerId||last.searchGeneration!==gen))throw reject();
    if(await this.decision(q,terms.offerId))throw reject();
    const replay=!!last&&same(last,terms);
    if(!replay&&terms.revision!==(last?last.revision+1:1))throw reject();
    const evidence=await this.authority.verifyProposal(q,terms);
    const now=await this.now(q);
    if(evidence.performerEligible!==true||evidence.pricingSnapshotCurrent!==true||
        terms.offeredAt>now.toISOString()||terms.expiresAt<=now.toISOString())throw reject();
    if(replay)return {kind:'published' as const,replayed:true};
    await q.query(`insert into sos_distant_offer_versions
      (order_id,search_event_id,offer_id,revision,customer_id,performer_id,terms,expires_at)
      values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
      [order.id,gen,terms.offerId,terms.revision,terms.customerId,terms.performerId,
       JSON.stringify(terms),terms.expiresAt]);
    return {kind:'published' as const,replayed:false};
  }

  /** Read only current versions; do not present superseded or decided offers. */
  async list(actorId:string,orderId:string){
    return this.transaction(async q=>{
      const order=await this.lockOrder(q,orderId);
      await this.owner(q,order,actorId);
      await this.enabled(q);
      const gen=await this.generation(q,order);
      if(await this.accepted(q,orderId,gen))return {offers:[] as DistantOfferTerms[],acceptedIntent:true};
      const rows=await q.query<VersionRow>(`select v.terms from sos_distant_offer_versions v
        where v.order_id=$1 and v.search_event_id=$2 and v.customer_id=$3
          and v.revision=(select max(n.revision) from sos_distant_offer_versions n where n.offer_id=v.offer_id)
          and not exists(select 1 from sos_distant_offer_decisions d where d.offer_id=v.offer_id)
          and v.expires_at>clock_timestamp() order by v.offer_id limit 101`,[orderId,gen,actorId]);
      if(rows.length>100)throw reject(); // no silently truncated decision set
      const offers:DistantOfferTerms[]=[];
      for(const row of rows){
        const terms=termsOf(row.terms);
        if(terms.orderId!==orderId||terms.customerId!==actorId||terms.searchGeneration!==gen||
            terms.service!==order.service)throw reject();
        const evidence=await this.authority.verifyProposal(q,terms);
        if(evidence.performerEligible===true&&evidence.pricingSnapshotCurrent===true)offers.push(terms);
      }
      const now=(await this.now(q)).toISOString();
      return {offers:offers.filter(t=>t.offeredAt<=now&&now<t.expiresAt),acceptedIntent:false};
    });
  }

  async decide(actorId:string,orderId:string,raw:unknown){
    const parsed=parseDistantDecision(raw);
    if(!parsed.success)throw bad('validation','Подтвердите точные условия предложения');
    const input=parsed.data;
    return this.transaction(async q=>{
      const order=await this.lockOrder(q,orderId);
      await this.owner(q,order,actorId);
      await this.enabled(q);
      const gen=await this.generation(q,order);
      const terms=await this.latest(q,input.terms.offerId);
      if(!terms||terms.orderId!==orderId||terms.customerId!==actorId||
          terms.searchGeneration!==gen||terms.service!==order.service||!same(terms,input.terms))throw reject();
      const existing=await this.decision(q,terms.offerId);
      if(existing){
        if(existing.decision!==input.decision||existing.revision!==String(terms.revision))throw reject();
        return {kind:input.decision==='accept'?'accepted_intent' as const:'declined_intent' as const,
          decidedAt:new Date(existing.decided_at).toISOString(),replayed:true};
      }
      if(await this.accepted(q,orderId,gen))throw reject();
      const evidence=input.decision==='accept'?await this.authority.verifyProposal(q,terms):
        {performerEligible:false,pricingSnapshotCurrent:false};
      const result=evaluateDistantConsent({orderId,customerId:actorId,orderStatus:order.status,
        isSos:order.is_sos,service:order.service,searchGeneration:gen,customerMayDecide:true,
        featureEnabled:true,...evidence,now:await this.now(q)},terms,input);
      if(result.kind==='rejected')throw reject();
      await q.query(`insert into sos_distant_offer_decisions
        (order_id,search_event_id,offer_id,revision,customer_id,decision,decided_at)
        values ($1,$2,$3,$4,$5,$6,$7)`,
        [orderId,gen,terms.offerId,terms.revision,actorId,input.decision,result.decidedAt]);
      return {kind:result.kind,decidedAt:result.decidedAt,replayed:false};
    });
  }
}
