import {grantKey,type AdminTariffGrant,type TariffReviewKey,type TariffDecision} from './consultTariffAdminView.ts';
export const TARIFF_PASSWORD_PATH='/api/admin/consult/tariff/confirm';
export type PasswordPromptView=Readonly<{review:TariffReviewKey;decision:TariffDecision;busy:boolean}>;
type Deps=Readonly<{currentGrant:()=>AdminTariffGrant|null;active:()=>boolean;
  post:(path:string,body:unknown)=>Promise<unknown>;changed:(v:PasswordPromptView|null)=>void}>;
type Pending={scope:string;view:PasswordPromptView;resolve:(v:string|null)=>void};
const audit=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const valid=(r:TariffReviewKey,d:TariffDecision)=>!!r&&audit(r.settingsAuditId)&&typeof r.pricingDigest==='string'&&/^[a-f0-9]{64}$/.test(r.pricingDigest)&&
  (r.lastDecisionId===null||audit(r.lastDecisionId))&&(d==='approve'||d==='revoke');
export function decodePasswordConfirmation(raw:unknown):string|null{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const r=raw as Record<string,unknown>;
  return Object.keys(r).length===2&&Object.hasOwn(r,'kind')&&Object.hasOwn(r,'confirmation')&&
    r.kind==='confirmation'&&typeof r.confirmation==='string'&&/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(r.confirmation)?r.confirmation:null;
}
/** Memory-only prompt controller. Password is supplied once on submit,
 * never in view/state/storage. Cancellation resolves the waiting decision
 * as null even when the network request completes later. */
export function createConsultTariffPasswordFlow(d:Deps,enabled=false){
  let pending:Pending|null=null,inFlight=false;
  const scope=()=>enabled&&d.active()?grantKey(d.currentGrant()):null;
  function finish(p:Pending,value:string|null){
    if(pending!==p)return;
    pending=null;p.resolve(value);d.changed(null);
  }
  return {
    confirm(review:TariffReviewKey,decision:TariffDecision):Promise<string|null>{
      const g=scope();if(!g||pending||inFlight||!valid(review,decision))return Promise.resolve(null);
      const view=Object.freeze({review:Object.freeze({settingsAuditId:review.settingsAuditId,pricingDigest:review.pricingDigest,lastDecisionId:review.lastDecisionId}),decision,busy:false});
      return new Promise(resolve=>{pending={scope:g,view,resolve};d.changed(view);});
    },
    async submit(password:string):Promise<void>{
      const p=pending;
      if(!p||inFlight)return;
      if(scope()!==p.scope||typeof password!=='string'||!password.length||password.length>128){finish(p,null);return;}
      inFlight=true;d.changed({...p.view,busy:true});
      try{
        const result=await d.post(TARIFF_PASSWORD_PATH,{review:p.view.review,decision:p.view.decision,confirmed:true,password});
        if(pending===p)finish(p,scope()===p.scope?decodePasswordConfirmation(result):null);
      }catch{finish(p,null);}finally{inFlight=false;}
    },
    cancel(){if(pending)finish(pending,null);},
    invalidate(){if(pending&&scope()!==pending.scope)finish(pending,null);}
  };
}
