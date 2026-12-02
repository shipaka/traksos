import type {Db} from '../db/index.ts';
import type {AuthService} from '../services/auth.ts';
import type {Router} from './router.ts';
import {NextWorkExistingInviteHint,validInviteHintPolicy} from '../services/nextWorkExistingInviteHint.ts';
import {NextWorkInviteEligibility,type InviteHintResidualPolicy} from '../services/nextWorkInviteEligibility.ts';
import {NextWorkAccountAuthority,NextWorkVehicleAuthority} from '../services/nextWorkAccountAuthority.ts';
import {NextWorkConsentBudgetRetention,type ConsentRetentionPolicy} from '../services/nextWorkConsentBudgetRetention.ts';
import {NextWorkRegionalAuthority} from '../services/nextWorkRegionalAuthority.ts';
import {NextWorkOrdinaryInviteProof,validOrdinaryInviteProofPolicy,type OrdinaryInviteProofPolicy} from '../services/nextWorkOrdinaryInviteProof.ts';
import {NextWorkInviteConsent,NextWorkInviteConsentRead,NextWorkInviteConsentGate,
  type InviteConsentAuthority,type InviteConsentReadAuthority} from '../services/nextWorkInviteConsent.ts';
import {NextWorkInviteHintBudget,type InviteHintBudgetPolicy} from '../services/nextWorkInviteHintBudget.ts';
import {NextWorkInviteHintBudgetRetention,type InviteHintBudgetRetentionPolicy} from '../services/nextWorkInviteHintBudgetRetention.ts';
import {NextWorkConsentBudget,validConsentBudgetPolicy,type ConsentBudgetPolicy} from '../services/nextWorkConsentBudget.ts';
import {NEXT_WORK_HINT_PATH,registerNextWorkExistingInviteHintRoutes} from './nextWorkExistingInviteHintRoutes.ts';
import {NEXT_WORK_CONSENT_PATH,registerNextWorkInviteConsentRoutes} from './nextWorkInviteConsentRoutes.ts';

export interface NextWorkModuleConfig{
  production:boolean;sandbox:boolean;schemaReady:boolean;managementEnabled:boolean;hintsEnabled:boolean;
  termsVersion:string;completionWindowMs:number;
  hintBudget:InviteHintBudgetPolicy;consentBudget:ConsentBudgetPolicy;
  retention:InviteHintBudgetRetentionPolicy;
  consentRetention?:ConsentRetentionPolicy;
  ordinaryProof?:OrdinaryInviteProofPolicy;
  maxHintLeaseMs?:number;
}
export interface NextWorkModuleDeps{
  db:Db;auth:Pick<AuthService,'authenticate'>;
  consentAuthority:InviteConsentAuthority&InviteConsentReadAuthority;
  /** Remaining canonical vehicle/account/service area policy. Never an allow-all fallback. */
  remaining:InviteHintResidualPolicy;
  now:()=>number;
}
const cap=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=100000;
function validHintBudget(p:InviteHintBudgetPolicy){
  return p?.enabled===true&&cap(p.globalPerMinute)&&cap(p.actorPerMinute)&&cap(p.sessionPerMinute)&&
    p.sessionPerMinute<=p.actorPerMinute&&p.actorPerMinute<=p.globalPerMinute;
}
/** Single optional server composition, not invoked by app.ts. No migration or
 * scheduler is installed. No partial hint rollout without consent management. */
export function registerNextWorkModule(r:Router,d:NextWorkModuleDeps,raw:NextWorkModuleConfig){
  if(raw.production!==true||raw.sandbox!==false||raw.schemaReady!==true||
    raw.managementEnabled!==true||d.db.driver!=='pg'||typeof raw.termsVersion!=='string'||
    !/^[a-zA-Z0-9._-]{1,64}$/.test(raw.termsVersion)||!validConsentBudgetPolicy(raw.consentBudget)||
    typeof d.auth?.authenticate!=='function'||typeof d.consentAuthority?.permitsRead!=='function'||
    typeof d.consentAuthority?.permitsChange!=='function')return {kind:'disabled'} as const;
  const ordinaryProof=raw.ordinaryProof?Object.freeze({...raw.ordinaryProof}):undefined;
  const hintPolicy=Object.freeze({enabled:raw.hintsEnabled===true,completionWindowMs:raw.completionWindowMs,
    maxLocationAgeMs:ordinaryProof?.maxLocationAgeMs??0,maxHintLeaseMs:raw.maxHintLeaseMs??0,termsVersion:raw.termsVersion});
  const hints=validInviteHintPolicy(hintPolicy)&&validOrdinaryInviteProofPolicy(ordinaryProof)&&validHintBudget(raw.hintBudget)&&
    typeof d.remaining?.permits==='function'&&typeof d.now==='function';
  // Reject duplicate composition before mounting any route.
  if(r.match('GET',NEXT_WORK_CONSENT_PATH)||r.match('POST',NEXT_WORK_CONSENT_PATH)||
    r.match('POST',NEXT_WORK_HINT_PATH))return {kind:'disabled'} as const;
  const consentPolicy=Object.freeze({enabled:hints,termsVersion:raw.termsVersion});
  const consentBudget=new NextWorkConsentBudget(d.db,structuredClone(raw.consentBudget));
  const account=new NextWorkAccountAuthority(d.consentAuthority);
  const consentRetention=new NextWorkConsentBudgetRetention(d.db,raw.consentRetention??{enabled:false,retentionMinutes:0,batchSize:0});
  registerNextWorkInviteConsentRoutes(r,{
    auth:d.auth,reader:new NextWorkInviteConsentRead(d.db,account,consentPolicy),
    writer:new NextWorkInviteConsent(d.db,account,consentPolicy),budget:consentBudget
  },{enabled:true,schemaReady:true,production:true,sandbox:false});
  if(!hints||!validOrdinaryInviteProofPolicy(ordinaryProof))return {kind:'management_only',consentRetention} as const;
  const ordinary=new NextWorkOrdinaryInviteProof(d.remaining,ordinaryProof);
  const region=new NextWorkRegionalAuthority(new NextWorkVehicleAuthority(ordinary));
  const authority=new NextWorkInviteEligibility(new NextWorkInviteConsentGate(consentPolicy,region));
  const reader=new NextWorkExistingInviteHint(d.db,authority,hintPolicy);
  registerNextWorkExistingInviteHintRoutes(r,{auth:d.auth,reader,
    budget:new NextWorkInviteHintBudget(d.db,{...raw.hintBudget}),now:d.now},
    {enabled:true,production:true,sandbox:false});
  return {kind:'ready',consentRetention,retention:new NextWorkInviteHintBudgetRetention(d.db,{...raw.retention})} as const;
}
