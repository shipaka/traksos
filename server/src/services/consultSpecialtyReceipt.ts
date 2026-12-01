import type { Db } from '../db/index.ts';
import type { ConsultConsent, ConsultScope } from '../domain/consultSpecialtyQuote.ts';
import { lockedConsultScope } from './consultSpecialtyQuotePolicy.ts';
import { classifyConsultDispatch } from './consultSpecialtyDispatch.ts';

export type ConsultReceipt = { kind:'recorded'; orderId:string } | { kind:'unknown' };
const unknown=():ConsultReceipt=>({kind:'unknown'});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const ms=(x:unknown):number|null=>typeof x==='string'&&/^\d+$/.test(x)&&Number.isSafeInteger(Number(x))?Number(x):null;
type Link={id:string;client_id:string;actor_id:string;vehicle_id:string|null;specialty:string;tariff_revision:string;total:number;issued_ms:string;expires_ms:string;consumed_ms:string|null;order_id:string|null};
type Order={id:string;client_id:string;created_by:string;vehicle_id:string|null;service:string;estimate:unknown;client_fee_pct:number|string;is_sos:boolean};

/** Positive-only historical lookup. No create, retry, payment or dispatch.
 * Caller must authenticate canonical bearer, reserve durable admission and
 * recheck the session before returning the result to the original requester. */
export class ConsultSpecialtyReceipt {
  constructor(private db:Db,private enabled=false){}
  async read(scope:ConsultScope,sessionHash:string,consent:ConsultConsent):Promise<ConsultReceipt>{
    if(!this.enabled||this.db.driver!=='pg'||!uuid(scope.clientId)||!uuid(scope.actorId)||
       !(scope.vehicleId===null||uuid(scope.vehicleId))||!/^[a-f0-9]{64}$/.test(sessionHash)||
       !consent||consent.accepted!==true||!uuid(consent.quoteId)||
       typeof consent.specialty!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(consent.specialty)||
       typeof consent.tariffRevision!=='string'||!consent.tariffRevision.trim()||consent.tariffRevision.length>128||
       !Number.isInteger(consent.total)||consent.total<=0||consent.total>2147483647)return unknown();
    const s={...scope}, c={...consent};
    return this.db.tx<ConsultReceipt>(async q=>{
      // Consumed links are immutable; no absence result can establish that
      // an in-flight consent will not subsequently commit.
      const link=await q.one<Link>(
        'select id,client_id,actor_id,vehicle_id,specialty,tariff_revision,total,issued_ms::text,expires_ms::text,consumed_ms::text,order_id from consult_specialty_quotes where id=$1 and client_id=$2 and actor_id=$3 and vehicle_id is not distinct from $4::uuid for share',
        [c.quoteId,s.clientId,s.actorId,s.vehicleId]);
      if(!link||link.id!==c.quoteId||link.client_id!==s.clientId||link.actor_id!==s.actorId||link.vehicle_id!==s.vehicleId||
         link.specialty!==c.specialty||link.tariff_revision!==c.tariffRevision||link.total!==c.total||!uuid(link.order_id))return unknown();
      const issued=ms(link.issued_ms),expires=ms(link.expires_ms),consumed=ms(link.consumed_ms);
      if(issued===null||expires===null||consumed===null||expires<=issued||expires-issued>300000||consumed<issued||consumed>=expires)return unknown();
      if(!await lockedConsultScope(q,sessionHash,s,false))return unknown();
      const order=await q.one<Order>(
        'select id,client_id,created_by,vehicle_id,service,estimate,client_fee_pct,is_sos from orders where id=$1 and client_id=$2 and created_by=$3 and vehicle_id is not distinct from $4::uuid for share',
        [link.order_id,s.clientId,s.actorId,s.vehicleId]);
      if(!order||order.id!==link.order_id||order.client_id!==s.clientId||order.created_by!==s.actorId||order.vehicle_id!==s.vehicleId||
         order.is_sos!==false||!(order.client_fee_pct===0||(typeof order.client_fee_pct==='string'&&/^0(?:\.0+)?$/.test(order.client_fee_pct))))return unknown();
      const classified=classifyConsultDispatch(order);
      if(classified.kind!=='specialty'||classified.value.quoteId!==c.quoteId||classified.value.specialty!==c.specialty||
         classified.value.tariffRevision!==c.tariffRevision||classified.value.total!==c.total)return unknown();
      // No new tariff lookup and no reauthorization to spend. Historical
      // quote expiry does not invalidate a successfully consumed receipt.
      const final=await q.one<{ok:number}>(
        'select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',[sessionHash,s.actorId]);
      const clock=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms');
      const now=ms(clock?.ms);
      if(final?.ok!==1||now===null||now<consumed)return unknown();
      return {kind:'recorded',orderId:order.id};
    });
  }
}
