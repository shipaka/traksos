import type {Db} from '../db/index.ts';
import type {ConsultQuoteHttpDeps} from '../http/consultSpecialtyQuoteRoutes.ts';
import {lockedConsultQuotePolicy} from './consultSpecialtyQuotePolicy.ts';
import {ConsultSpecialtyQuoteStore} from './consultSpecialtyQuoteStore.ts';
import {approvedConsultTariffFromSettings,consultTariffApprovalConfig,type ConsultTariffApprovalConfig} from './consultSpecialtyApprovedTariff.ts';
import {createConsultSpecialtyAdmission,type ConsultSpecialtyAdmissionPolicy} from './consultSpecialtyAdmission.ts';
import {lockedConsultOfferProof} from './consultSpecialtyOfferAuthority.ts';
import {ConsultSpecialtyTermsStore,type ConsultPaymentAuthority} from './consultSpecialtyTermsStore.ts';

type Config=Readonly<{enabled?:boolean;production:boolean;sandbox:boolean;ttlMs:number;
  auditPrivilegesReady:boolean;admissionSchemaReady:boolean;offerAuthorityReady:boolean;
  tariff:ConsultTariffApprovalConfig;admission:ConsultSpecialtyAdmissionPolicy}>;
/** Concrete quote-only candidate, deliberately cannot create orders or
 * reserve consent. Full checkout requires a separate complete terms/writer
 * integration, not conversion of the legal proof into a purchase capability.
 */
export function composeConsultSpecialtyQuoteOnly(db:Db,auth:ConsultQuoteHttpDeps['auth'],c:Config):ConsultQuoteHttpDeps|null{
  return composeReviewCandidate(db,auth,c);
}
type ReviewConfig=Config&Readonly<{termsEnabled?:boolean;termsSchemaReady:boolean;paymentAuthorityReady:boolean}>;
/** Deliberately separate review capability. No actual payment provider is supplied by the app. */
export function composeConsultSpecialtyReviewOnly(db:Db,auth:ConsultQuoteHttpDeps['auth'],c:ReviewConfig,payment:ConsultPaymentAuthority):ConsultQuoteHttpDeps|null{
  if(c.termsEnabled!==true||c.termsSchemaReady!==true||c.paymentAuthorityReady!==true||typeof payment!=='function')return null;
  return composeReviewCandidate(db,auth,c,payment);
}
function composeReviewCandidate(db:Db,auth:ConsultQuoteHttpDeps['auth'],c:Config,payment?:ConsultPaymentAuthority):ConsultQuoteHttpDeps|null{
  if(c.enabled!==true||c.production!==true||c.sandbox!==false||db.driver!=='pg'||
    c.auditPrivilegesReady!==true||c.admissionSchemaReady!==true||c.offerAuthorityReady!==true||
    !Number.isSafeInteger(c.ttlMs)||c.ttlMs<=0||c.ttlMs>300000||
    typeof auth?.authenticate!=='function'||!c.tariff||!consultTariffApprovalConfig(c.tariff))return null;
  const admission=createConsultSpecialtyAdmission(db,c.admission,true);
  if(!admission)return null;
  const tariff=approvedConsultTariffFromSettings(c.tariff),ttl=c.ttlMs;
  const deps:ConsultQuoteHttpDeps={
    auth,now:()=>Date.now(),
    reserve:(b,lane)=>lane==='issue'?admission({actorId:b.scope.actorId,clientId:b.scope.clientId},b.sessionHash,'issue'):Promise.resolve(false),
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
