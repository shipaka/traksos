import type {Db,Queryable} from '../db/index.ts';
import type {ConsultQuoteHttpDeps} from '../http/consultSpecialtyQuoteRoutes.ts';
import type {ConsultScope,ConsultConsent,ConsultQuote} from '../domain/consultSpecialtyQuote.ts';
import {ConsultSpecialtyQuoteStore,type ReservedConsultConsume} from './consultSpecialtyQuoteStore.ts';
import {lockedConsultQuotePolicy,type ApprovedConsultTariff} from './consultSpecialtyQuotePolicy.ts';
import {guardedConsultOrderInsert,type ConsultOrderTerms,type SharedFleetSpendFence} from './consultSpecialtyOrderGate.ts';
import {ConsultSpecialtyPending,type PendingTermsAuthority} from './consultSpecialtyPending.ts';
import {ConsultSpecialtyReceipt} from './consultSpecialtyReceipt.ts';

type Principal=Readonly<{actorId:string;clientId:string}>;
export type ConsultAdmissionLane='issue'|'pending_reserve'|'pending_read'|'consent'|'receipt';
/** A persistent shared atomic budget, not an in-process counter. It must
 * enforce global, actor and session bounds independently of vehicle/employer. */
export type ConsultAdmission=(scope:Principal,sessionHash:string,lane:ConsultAdmissionLane)=>Promise<boolean>;
type VerifyOrder=ReservedConsultConsume['verifyOrder'];
export type ConsultServerProviders=Readonly<{
  db:Db;
  auth:ConsultQuoteHttpDeps['auth'];
  admission:ConsultAdmission;
  approvedTariff:ApprovedConsultTariff;
  terms:PendingTermsAuthority;
  spendFence:SharedFleetSpendFence;
  /** Must use the canonical order writer and exact immutable terms revision,
   * with durable audit/idempotency/handoff within the same transaction. */
  writeOrder:(q:Queryable,id:string,quote:ConsultQuote,terms:ConsultOrderTerms,revision:string)=>Promise<void>;
  verifyOrder:VerifyOrder;
  now:()=>number;
}>;
type Settings=Readonly<{enabled?:boolean;production:boolean;sandbox:boolean;ttlMs:number}>;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const revision=(x:unknown):x is string=>typeof x==='string'&&!!x.trim()&&x.length<=128;
const principal=(s:Principal)=>!!s&&uuid(s.actorId)&&uuid(s.clientId);
const scopeOK=(s:ConsultScope)=>principal(s)&&(s.vehicleId===null||uuid(s.vehicleId))&&(s.actorId===s.clientId||s.vehicleId!==null);
const sameScope=(a:ConsultScope,b:ConsultScope)=>a.actorId===b.actorId&&a.clientId===b.clientId&&a.vehicleId===b.vehicleId;
const sameConsent=(a:ConsultConsent,b:ConsultConsent)=>a.quoteId===b.quoteId&&a.specialty===b.specialty&&a.tariffRevision===b.tariffRevision&&a.total===b.total&&a.accepted===true&&b.accepted===true;

/** Candidate dependency composition, never registers routes or starts jobs.
 * External providers are not implemented here. Activation requires actual
 * reviewed canonical providers, migrations, dispatch/cutover and recovery. */
export function composeConsultSpecialty(p:ConsultServerProviders,c:Settings):ConsultQuoteHttpDeps|null{
  if(c.enabled!==true||c.production!==true||c.sandbox!==false||p.db.driver!=='pg'||
    !Number.isSafeInteger(c.ttlMs)||c.ttlMs<=0||c.ttlMs>300000||
    typeof p.auth?.authenticate!=='function'||[p.admission,p.approvedTariff,p.terms,p.spendFence,p.writeOrder,p.verifyOrder,p.now].some(f=>typeof f!=='function'))return null;
  const {db,auth,admission,approvedTariff,terms,spendFence,writeOrder,verifyOrder,now}=p;
  const ttl=c.ttlMs;
  const budget=async(s:Principal,h:string,lane:ConsultAdmissionLane)=>{
    if(!principal(s)||!hash(h))return false;
    return await admission(Object.freeze({actorId:s.actorId,clientId:s.clientId}),h,lane)===true;
  };
  // Both reserve and consume use this same provider. Bind arguments to the
  // request snapshot, even if a downstream component accidentally changes them.
  function boundTerms(scope:ConsultScope,consent:ConsultConsent,rev:string):PendingTermsAuthority{
    return async(q,s,v,r)=>sameScope(s,scope)&&sameConsent(v,consent)&&r===rev&&
      await terms(q,{...scope},{...consent},rev)===true;
  }
  return {
    auth,now,
    reserve:(b,lane)=>scopeOK(b.scope)?budget(b.scope,b.sessionHash,lane):Promise.resolve(false),
    reservePendingRead:b=>budget(b.scope,b.sessionHash,'pending_read'),
    async issue(b,specialty){
      if(!scopeOK(b.scope)||!hash(b.sessionHash))return null;
      const store=new ConsultSpecialtyQuoteStore(db,lockedConsultQuotePolicy(b.sessionHash,approvedTariff),true);
      return store.issue({...b.scope},specialty,ttl);
    },
    async reservePending(b,v,r){
      if(!scopeOK(b.scope)||!hash(b.sessionHash)||!revision(r)||!v||v.accepted!==true)return false;
      const s={...b.scope},consent={...v};
      return new ConsultSpecialtyPending(db,boundTerms(s,consent,r),true).reserve(s,b.sessionHash,consent,r);
    },
    async consume(b,v,r){
      if(!scopeOK(b.scope)||!hash(b.sessionHash)||!revision(r)||!v||v.accepted!==true)return {status:'requote'};
      const s={...b.scope},consent={...v},h=b.sessionHash;
      const policy=lockedConsultQuotePolicy(h,approvedTariff);
      const gate:ReservedConsultConsume={
        termsRevision:r,authorize:boundTerms(s,consent,r),
        verifyOrder:async(q,id,scope,received,rev)=>sameScope(scope,s)&&sameConsent(received,consent)&&rev===r&&
          await verifyOrder(q,id,{...s},{...consent},r)===true
      };
      const insert=guardedConsultOrderInsert(policy,spendFence,async(q,id,quote,t)=>{
        if(!sameScope(quote.scope,s)||quote.id!==consent.quoteId||quote.specialty!==consent.specialty||
           quote.total!==consent.total||quote.tariffRevision!==consent.tariffRevision)throw new Error('consult_composition_binding_mismatch');
        await writeOrder(q,id,quote,t,r);
      });
      return new ConsultSpecialtyQuoteStore(db,policy,true).consume(s,consent,insert,gate);
    },
    async readPending(b){
      if(!principal(b.scope)||!hash(b.sessionHash))return null;
      // read never invokes terms authority; a later ban on buying must not
      // itself suppress a historical proof. No alternate write path.
      return new ConsultSpecialtyPending(db,terms,true).read(b.scope.actorId,b.scope.clientId,b.sessionHash);
    },
    async receipt(b,v){
      if(!scopeOK(b.scope)||!hash(b.sessionHash))return {kind:'unknown'};
      return new ConsultSpecialtyReceipt(db,true).read({...b.scope},b.sessionHash,{...v});
    }
  };
}
