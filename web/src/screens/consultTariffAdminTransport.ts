import {decodeTariffReview,decisionKey,grantKey,recordedDecision,type AdminTariffGrant,type TariffReview,type TariffReviewKey,type TariffDecision} from './consultTariffAdminView.ts';
type Deps=Readonly<{
  currentGrant:()=>AdminTariffGrant|null;
  active:()=>boolean;
  /** Canonical authenticated non-retrying POST, bound to the current bearer. */
  post:(path:string,body:unknown)=>Promise<unknown>;
  /** Independent privileged confirmation UI/provider. Must return a fresh
   * server-issued single-use grant for the exact decision, not a local flag. */
  confirm:(review:TariffReviewKey,decision:TariffDecision)=>Promise<string|null>;
}>;
const reviewPath='/api/admin/consult/tariff/review',decisionPath='/api/admin/consult/tariff/decision';
const unknown=()=>({kind:'unknown'} as const);
const sameReview=(a:TariffReviewKey,b:TariffReviewKey)=>a.settingsAuditId===b.settingsAuditId&&a.pricingDigest===b.pricingDigest&&a.lastDecisionId===b.lastDecisionId;
const confirmationOK=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
/** Retain per authenticated root. No storage, automatic read or retries.
 * A decision consumes the local reviewed snapshot before any await. The
 * next decision needs an explicit fresh read even after network failure. */
export function createConsultTariffAdminTransport(d:Deps,enabled=false){
  let busy=false,epoch=0,saved:{scope:string;value:TariffReview}|null=null;
  const current=()=>enabled&&d.active()?grantKey(d.currentGrant()):null;
  return {
    async read():Promise<unknown>{
      if(busy)return unknown();
      saved=null;
      const scope=current();if(!scope)return unknown();
      busy=true;const ticket=epoch;
      try{
        const value=decodeTariffReview(await d.post(reviewPath,{}));
        if(!value||ticket!==epoch||current()!==scope)return unknown();
        saved={scope,value};return value;
      }catch{return unknown();}finally{busy=false;}
    },
    async decide(review:TariffReviewKey,decision:TariffDecision,confirmed:true):Promise<unknown>{
      if(busy)return unknown();
      const scope=current(),g=d.currentGrant(),snapshot=saved;
      if(!scope||!snapshot||snapshot.scope!==scope||confirmed!==true||!review||
         !sameReview(review,snapshot.value.review)||!decisionKey(g,snapshot.value,decision))return unknown();
      busy=true;saved=null;const ticket=epoch;
      const stable=snapshot.value.review;
      try{
        const confirmation=await d.confirm(stable,decision);
        if(!confirmationOK(confirmation)||ticket!==epoch||current()!==scope)return unknown();
        const result=await d.post(decisionPath,{review:stable,decision,confirmed:true,confirmation});
        return ticket===epoch&&current()===scope&&recordedDecision(result,snapshot.value,decision)?result:unknown();
      }catch{return unknown();}finally{busy=false;}
    },
    invalidate(){epoch++;saved=null;}
  };
}
