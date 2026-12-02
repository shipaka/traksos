import type {Db} from '../db/index.ts';
import type {ConsultQuoteHttpDeps} from '../http/consultSpecialtyQuoteRoutes.ts';
import {lockedConsultQuotePolicy,lockedConsultScope} from './consultSpecialtyQuotePolicy.ts';
import {ConsultSpecialtyQuoteStore} from './consultSpecialtyQuoteStore.ts';
import {approvedConsultTariffFromSettings,consultTariffApprovalConfig,consultSpecialtyPrices,type ConsultTariffApprovalConfig} from './consultSpecialtyApprovedTariff.ts';
import {createConsultSpecialtyAdmission,type ConsultSpecialtyAdmissionPolicy} from './consultSpecialtyAdmission.ts';
import {lockedConsultOfferProof} from './consultSpecialtyOfferAuthority.ts';
import {ConsultSpecialtyTermsStore,type ConsultPaymentAuthority} from './consultSpecialtyTermsStore.ts';

export type ConsultSpecialtyQuoteConfig=Readonly<{enabled?:boolean;production:boolean;sandbox:boolean;ttlMs:number;
  auditPrivilegesReady:boolean;admissionSchemaReady:boolean;offerAuthorityReady:boolean;
  tariff:ConsultTariffApprovalConfig;admission:ConsultSpecialtyAdmissionPolicy}>;
/** Concrete quote-only candidate, deliberately cannot create orders or
 * reserve consent. Full checkout requires a separate complete terms/writer
 * integration, not conversion of the legal proof into a purchase capability.
 */
export function composeConsultSpecialtyQuoteOnly(db:Db,auth:ConsultQuoteHttpDeps['auth'],c:ConsultSpecialtyQuoteConfig):ConsultQuoteHttpDeps|null{
  return composeReviewCandidate(db,auth,c);
}
type ReviewConfig=ConsultSpecialtyQuoteConfig&Readonly<{termsEnabled?:boolean;termsSchemaReady:boolean;paymentAuthorityReady:boolean}>;
/** Deliberately separate review capability. No actual payment provider is supplied by the app. */
export function composeConsultSpecialtyReviewOnly(db:Db,auth:ConsultQuoteHttpDeps['auth'],c:ReviewConfig,payment:ConsultPaymentAuthority):ConsultQuoteHttpDeps|null{
  if(c.termsEnabled!==true||c.termsSchemaReady!==true||c.paymentAuthorityReady!==true||typeof payment!=='function')return null;
  return composeReviewCandidate(db,auth,c,payment);
}
function composeReviewCandidate(db:Db,auth:ConsultQuoteHttpDeps['auth'],c:ConsultSpecialtyQuoteConfig,payment?:ConsultPaymentAuthority):ConsultQuoteHttpDeps|null{
  if(c.enabled!==true||c.production!==true||c.sandbox!==false||db.driver!=='pg'||
    c.auditPrivilegesReady!==true||c.admissionSchemaReady!==true||c.offerAuthorityReady!==true||
    !Number.isSafeInteger(c.ttlMs)||c.ttlMs<=0||c.ttlMs>300000||
    typeof auth?.authenticate!=='function'||!c.tariff||!consultTariffApprovalConfig(c.tariff))return null;
  const admission=createConsultSpecialtyAdmission(db,c.admission,true);
  if(!admission)return null;
  const tariff=approvedConsultTariffFromSettings(c.tariff),ttl=c.ttlMs;
  const registry=new Set(c.tariff.specialties);
  const deps:ConsultQuoteHttpDeps={
    auth,now:()=>Date.now(),
    reserve:(b,lane)=>lane==='issue'?admission({actorId:b.scope.actorId,clientId:b.scope.clientId},b.sessionHash,'issue'):Promise.resolve(false),
    async capability(b){
      return db.tx(async q=>{
        if(!await lockedConsultScope(q,b.sessionHash,b.scope,true))return null;
        await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos-settings:pricing']);
        const row=await q.one<{value:unknown}>("select value from settings where key='pricing' for share");
        const prices=consultSpecialtyPrices(row?.value,registry);
        if(!prices)return null;
        const ids=Object.keys(prices).sort();
        if(!ids.length||ids.length>100)return null;
        const approved=await tariff(q,row!.value as Record<string,unknown>,ids[0]);
        if(!approved||!approved.enabled||ids.some(id=>approved.specialties[id]!==prices[id]))return null;
        const offer=await lockedConsultOfferProof(q,b.scope.actorId);
        if(!offer||!await lockedConsultScope(q,b.sessionHash,b.scope,true))return null;
        return {specialties:ids,clientOfferId:offer.clientOfferId,privacyOfferId:offer.privacyOfferId};
      });
    },
    async issue(b,specialty){
      const base=lockedConsultQuotePolicy(b.sessionHash,tariff);
      const store=new ConsultSpecialtyQuoteStore(db,async(q,s,requested)=>{
        const priced=await base(q,s,requested);
        if(!priced||!await lockedConsultOfferProof(q,s.actorId))return null;
        return priced;
      },true);
      return store.issue({...b.scope},specialty,ttl);
    }
  };
  if(payment){
    const terms=new ConsultSpecialtyTermsStore(db,{approvedTariff:tariff,payment},true);
    deps.prepareTerms=(b,id,draft)=>terms.prepare(b.scope,b.sessionHash,id,draft);
  }
  return Object.freeze(deps);
}
