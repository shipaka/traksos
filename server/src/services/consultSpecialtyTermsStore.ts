import type {Db,Queryable} from '../db/index.ts';
import {validateConsultSpecialtyConsent,type ConsultQuote,type ConsultScope,type ConsultConsent} from '../domain/consultSpecialtyQuote.ts';
import {createConsultTermsReview,decodeConsultTermsSnapshot,decodeConsultTermsDraft,matchesConsultTermsConsent,
  type ConsultTermsDraft,type ConsultTermsReview,type ConsultVehicleSnapshot,type ConsultPaymentMethod} from '../domain/consultSpecialtyTerms.ts';
import {lockedConsultQuotePolicy,type ApprovedConsultTariff} from './consultSpecialtyQuotePolicy.ts';
import {lockedConsultOfferProof} from './consultSpecialtyOfferAuthority.ts';
import type {PendingTermsAuthority} from './consultSpecialtyPending.ts';

type Row={id:string;actor_id:string;client_id:string;vehicle_id:string|null;specialty:string;tariff_revision:string;total:number;
  issued_ms:string;expires_ms:string;order_id:string|null;pending_ms:string|null;terms_revision:string|null;terms_snapshot:unknown};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const revision=(v:unknown):v is string=>typeof v==='string'&&/^consult-terms:[a-f0-9]{64}$/.test(v);
const ms=(v:unknown):number|null=>typeof v==='string'&&/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
const scopeOK=(s:ConsultScope)=>!!s&&uuid(s.actorId)&&uuid(s.clientId)&&(s.vehicleId===null||uuid(s.vehicleId))&&(s.actorId===s.clientId||s.vehicleId!==null);
const fields='id,actor_id,client_id,vehicle_id,specialty,tariff_revision,total,issued_ms::text,expires_ms::text,order_id,pending_ms::text,terms_revision,terms_snapshot';
/** No default: actual canonical payment authority must independently approve
 * the method for this payer/order, under the same transaction, and return a
 * stable revision binding all relevant policy. No provider calls or charges.
 * Existing disconnected payments must produce null, not an invented revision. */
export type ConsultPaymentAuthority=(q:Queryable,scope:ConsultScope,quote:ConsultQuote,method:ConsultPaymentMethod)=>Promise<string|null>;
type Providers=Readonly<{approvedTariff:ApprovedConsultTariff;payment:ConsultPaymentAuthority}>;
function quoteOf(r:Row,s:ConsultScope,id:string):ConsultQuote|null{
  const a=ms(r.issued_ms),b=ms(r.expires_ms);
  if(r.id!==id||r.actor_id!==s.actorId||r.client_id!==s.clientId||r.vehicle_id!==s.vehicleId||
    a===null||b===null||b<=a||b-a>300000||typeof r.specialty!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(r.specialty)||
    typeof r.tariff_revision!=='string'||!r.tariff_revision.trim()||r.tariff_revision.length>128||!Number.isSafeInteger(r.total)||r.total<=0||r.total>2147483647)return null;
  return {id,scope:{...s},specialty:r.specialty,tariffRevision:r.tariff_revision,total:r.total,issuedAt:a,expiresAt:b};
}
async function load(q:Queryable,s:ConsultScope,id:string){
  return q.one<Row>('select '+fields+' from consult_specialty_quotes where id=$1 and actor_id=$2 and client_id=$3 and vehicle_id is not distinct from $4::uuid for update',[id,s.actorId,s.clientId,s.vehicleId]);
}
async function clock(q:Queryable){return ms((await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms'))?.ms);}
const consentOf=(q:ConsultQuote):ConsultConsent=>({quoteId:q.id,specialty:q.specialty,tariffRevision:q.tariffRevision,total:q.total,accepted:true});
async function currentReview(q:Queryable,p:Providers,h:string,quote:ConsultQuote,draft:ConsultTermsDraft):Promise<ConsultTermsReview|null>{
  const policy=await lockedConsultQuotePolicy(h,p.approvedTariff)(q,quote.scope,quote.specialty);
  if(!policy)return null;
  const vehicle=quote.scope.vehicleId===null?null:await q.one<ConsultVehicleSnapshot>(
    'select id,brand,model,year from vehicles where id=$1 and owner_id=$2 for share',[quote.scope.vehicleId,quote.scope.clientId]);
  if(quote.scope.vehicleId!==null&&!vehicle)return null;
  const legal=await lockedConsultOfferProof(q,quote.scope.actorId);
  if(!legal)return null;
  const payment=await p.payment(q,{...quote.scope},structuredClone(quote),draft.paymentMethod);
  if(!payment)return null;
  const now=await clock(q);
  if(now===null||validateConsultSpecialtyConsent({quote,consent:consentOf(quote),scope:quote.scope,...policy,now})!=='accepted')return null;
  const live=await q.one<{ok:number}>('select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',[h,quote.scope.actorId]);
  if(live?.ok!==1)return null;
  return createConsultTermsReview(quote,draft,vehicle,legal,payment);
}
/** Candidate only. One immutable review per quote; no update/clear or fallback
 * writer, no public endpoint. A changed draft must obtain a new quote.
 * Both prepare and downstream reservation/consume use the same authority.
 */
export class ConsultSpecialtyTermsStore{
  private readonly providers:Providers;
  constructor(private db:Db,p:Providers,private enabled=false){this.providers=Object.freeze({...p});}
  private ready(){return this.enabled===true&&this.db.driver==='pg'&&typeof this.providers.approvedTariff==='function'&&typeof this.providers.payment==='function';}
  async prepare(s:ConsultScope,h:string,id:string,raw:unknown):Promise<ConsultTermsReview|null>{
    const draft=decodeConsultTermsDraft(raw);
    if(!this.ready()||!scopeOK(s)||!hash(h)||!uuid(id)||!draft)return null;
    const scope={...s},p=this.providers;
    return this.db.tx(async q=>{
      const row=await load(q,scope,id);
      if(!row||row.order_id!==null||row.pending_ms!==null)return null;
      const quote=quoteOf(row,scope,id);if(!quote)return null;
      const review=await currentReview(q,p,h,quote,draft);if(!review)return null;
      if(row.terms_revision!==null||row.terms_snapshot!==null){
        const prior=decodeConsultTermsSnapshot(row.terms_snapshot);
        return prior&&prior.revision===row.terms_revision&&prior.revision===review.revision?prior:null;
      }
      const saved=await q.one<{id:string}>('update consult_specialty_quotes set terms_revision=$2,terms_snapshot=$3::jsonb where id=$1 and terms_revision is null and terms_snapshot is null and pending_ms is null and order_id is null returning id',
        [id,review.revision,JSON.stringify(review.terms)]);
      if(saved?.id!==id)throw Error('consult_terms_save_mismatch');
      return review;
    });
  }
  /** Bind to canonical authenticated session. Caller already owns the same
   * quote transaction; never start a second transaction or accept client data. */
  authority(h:string):PendingTermsAuthority{
    return async(q,s,c,rev)=>{
      if(!this.ready()||!hash(h)||!scopeOK(s)||!c||c.accepted!==true||!uuid(c.quoteId)||!revision(rev))return false;
      const row=await load(q,s,c.quoteId);
      if(!row||row.order_id!==null||row.terms_revision!==rev)return false;
      const quote=quoteOf(row,s,c.quoteId),prior=decodeConsultTermsSnapshot(row.terms_snapshot);
      if(!quote||!prior||prior.revision!==rev||!matchesConsultTermsConsent(prior.terms,s,c))return false;
      const t=prior.terms,review=await currentReview(q,this.providers,h,quote,{description:t.description,problem:t.problem,paymentMethod:t.paymentMethod});
      return review?.revision===rev;
    };
  }
}
