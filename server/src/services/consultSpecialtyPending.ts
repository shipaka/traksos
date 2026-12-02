import type {Db,Queryable} from '../db/index.ts';
import type {ConsultScope,ConsultConsent} from '../domain/consultSpecialtyQuote.ts';
import {lockedConsultScope} from './consultSpecialtyQuotePolicy.ts';

type PendingRow={id:string;client_id:string;actor_id:string;vehicle_id:string|null;specialty:string;tariff_revision:string;total:number;
  issued_ms:string;expires_ms:string;order_id:string|null;pending_ms:string|null;pending_terms_revision:string|null};
export type PendingProof=Readonly<{scope:Readonly<{actorId:string;clientId:string}>;
  body:Readonly<ConsultConsent & {vehicleId:string|null}>}>;
/** Independent immutable full-order terms authority, locked through commit.
 * Must check exact scope, quote, approved payment/offer and consent revision.
 * No external network or side effects within the retryable transaction. */
export type PendingTermsAuthority=(q:Queryable,scope:ConsultScope,consent:ConsultConsent,termsRevision:string)=>Promise<boolean>;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const rev=(x:unknown):x is string=>typeof x==='string'&&!!x.trim()&&x.length<=128;
const specialty=(x:unknown):x is string=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(x);
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>0&&x<=2147483647;
const ms=(x:unknown):number|null=>typeof x==='string'&&/^[0-9]+$/.test(x)&&Number.isSafeInteger(Number(x))?Number(x):null;
const validScope=(s:ConsultScope)=>uuid(s.actorId)&&uuid(s.clientId)&&(s.vehicleId===null||uuid(s.vehicleId))&&(s.actorId===s.clientId||s.vehicleId!==null);
const hashOK=(h:string)=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h);
const validConsent=(c:ConsultConsent)=>!!c&&c.accepted===true&&uuid(c.quoteId)&&specialty(c.specialty)&&rev(c.tariffRevision)&&amount(c.total);
const fields='id,client_id,actor_id,vehicle_id,specialty,tariff_revision,total,issued_ms::text,expires_ms::text,order_id,pending_ms::text,pending_terms_revision';
function scopeOf(r:PendingRow):ConsultScope{return {actorId:r.actor_id,clientId:r.client_id,vehicleId:r.vehicle_id};}
function consentOf(r:PendingRow):ConsultConsent{return {quoteId:r.id,specialty:r.specialty,tariffRevision:r.tariff_revision,total:r.total,accepted:true};}
function interval(r:PendingRow):[number,number]|null{
  const a=ms(r.issued_ms),b=ms(r.expires_ms);
  return a!==null&&b!==null&&b>a&&b-a<=300000?[a,b]:null;
}
function exact(r:PendingRow,s:ConsultScope,c:ConsultConsent):boolean{
  return r.id===c.quoteId&&r.actor_id===s.actorId&&r.client_id===s.clientId&&r.vehicle_id===s.vehicleId&&
    r.specialty===c.specialty&&r.tariff_revision===c.tariffRevision&&r.total===c.total;
}
async function clock(q:Queryable){return ms((await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms'))?.ms);}
async function sessionLive(q:Queryable,h:string,a:string){
  return (await q.one<{ok:number}>('select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',[h,a]))?.ok===1;
}
/** Candidate durable reservation on the existing quote, not an order registry.
 * Uniqueness is actor-wide even across employers. A unique violation, timeout
 * or commit acknowledgement failure must propagate as ambiguous to the caller.
 * No expiry cleanup, clear, retry, order write or payment is allowed here. */
export class ConsultSpecialtyPending{
  constructor(private db:Db,private terms:PendingTermsAuthority,private enabled=false){}
  async reserve(scope:ConsultScope,sessionHash:string,consent:ConsultConsent,termsRevision:string):Promise<boolean>{
    if(!this.enabled||this.db.driver!=='pg'||!validScope(scope)||!hashOK(sessionHash)||!validConsent(consent)||!rev(termsRevision))return false;
    const s={...scope},c={...consent};
    return this.db.tx(async q=>{
      const r=await q.one<PendingRow>('select '+fields+' from consult_specialty_quotes where id=$1 and client_id=$2 and actor_id=$3 and vehicle_id is not distinct from $4::uuid for update',[c.quoteId,s.clientId,s.actorId,s.vehicleId]);
      if(!r||!exact(r,s,c)||r.order_id!==null||r.pending_ms!==null||r.pending_terms_revision!==null)return false;
      const window=interval(r);
      if(!window||!await lockedConsultScope(q,sessionHash,s,true)||
        await this.terms(q,{...s},{...c},termsRevision)!==true)return false;
      const now=await clock(q);
      if(now===null||now<window[0]||now>=window[1]||!await sessionLive(q,sessionHash,s.actorId))return false;
      // The partial unique index is the final cross-transaction fence;
      // NOT EXISTS is only a fast rejection for already committed reservations.
      const saved=await q.one<{id:string}>(
        'update consult_specialty_quotes set pending_ms=$2,pending_terms_revision=$3 where id=$1 and pending_ms is null and order_id is null and not exists(select 1 from consult_specialty_quotes p where p.actor_id=$4 and p.pending_ms is not null) returning id',
        [c.quoteId,now,termsRevision,s.actorId]);
      if(!saved)return false;
      if(saved.id!==c.quoteId)throw new Error('consult_pending_write_mismatch');
      return true;
    });
  }
  /** Read the original proof only in the currently authorized employer/vehicle
   * scope. Historical receipt access deliberately ignores permission to spend.
   * Null is not proof of no reservation, rollback or safe replacement. */
  async read(actorId:string,clientId:string,sessionHash:string):Promise<PendingProof|null>{
    if(!this.enabled||this.db.driver!=='pg'||!uuid(actorId)||!uuid(clientId)||!hashOK(sessionHash))return null;
    return this.db.tx(async q=>{
      const rows=await q.query<PendingRow>('select '+fields+' from consult_specialty_quotes where actor_id=$1 and client_id=$2 and pending_ms is not null limit 2 for share',[actorId,clientId]);
      if(rows.length!==1)return null;
      const r=rows[0],s=scopeOf(r),c=consentOf(r),window=interval(r),pending=ms(r.pending_ms);
      if(s.actorId!==actorId||s.clientId!==clientId||!validScope(s)||!validConsent(c)||!window||pending===null||
        pending<window[0]||pending>=window[1]||!rev(r.pending_terms_revision)||
        !(r.order_id===null||uuid(r.order_id))||!await lockedConsultScope(q,sessionHash,s,false))return null;
      const now=await clock(q);
      if(now===null||now<pending||!await sessionLive(q,sessionHash,actorId))return null;
      return {scope:{actorId,clientId},body:{...c,vehicleId:s.vehicleId}};
    });
  }
}
