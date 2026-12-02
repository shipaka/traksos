import {createHash} from 'node:crypto';
import type {AuthUser,Ctx,Router} from './router.ts';
import type {ConsultSpecialtyTariffApproval,TariffApprovalReview,TariffAdminReview} from '../services/consultSpecialtyTariffApproval.ts';
import type {ConsultTariffConfirmation} from '../services/consultTariffConfirmation.ts';
import {consultTariffAuditId} from '../services/consultSpecialtyApprovedTariff.ts';

export const TARIFF_ADMIN_REVIEW_PATH='/api/admin/consult/tariff/review';
export const TARIFF_ADMIN_CONFIRM_PATH='/api/admin/consult/tariff/confirm';
export const TARIFF_ADMIN_DECISION_PATH='/api/admin/consult/tariff/decision';
type Decision='approve'|'revoke';
type Binding=Readonly<{actorId:string;sessionHash:string}>;
type DecisionResponse={kind:'recorded';decision:Decision;revision:string}|{kind:'unknown'|'unavailable'};
export type TariffAdminHttpDeps=Readonly<{
  auth:{authenticate(token:string):Promise<AuthUser|null>};
  service:Pick<ConsultSpecialtyTariffApproval,'read'|'decide'>;
  /** Shared persistent limits per actor/session/global and separate lanes. */
  reserve:(b:Binding,lane:'review'|'decision'|'confirmation')=>Promise<boolean>;
  /** Trusted HTTPS and exact permitted origin policy. Must be derived at the
   * canonical ingress, never from untrusted forwarded headers. */
  secureRequest?:(c:Ctx)=>boolean;
  confirmation?:Pick<ConsultTariffConfirmation,'issue'>;
}>;
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const confirmationOK=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&Buffer.from(x,'base64url').toString('base64url')===x;
const unavailable=()=>({kind:'unavailable'} as const);
const unknown=()=>({kind:'unknown'} as const);
const admin=(u:AuthUser|null):u is AuthUser=>!!u&&uuid(u.id)&&u.status==='active'&&u.owner_id===null&&Array.isArray(u.roles)&&u.roles.length===1&&u.roles[0]==='admin';
function tokenFor(c:Ctx):string|null{
  if(c.query.toString()!==''||typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody,'utf8')>2048)return null;
  const h=c.req.headers.authorization,m=typeof h==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(h):null;
  return m&&confirmationOK(m[1])?m[1]:null;
}
async function live(d:TariffAdminHttpDeps,token:string,actorId:string){
  const u=await d.auth.authenticate(token);return admin(u)&&u.id===actorId;
}
async function bind(c:Ctx,d:TariffAdminHttpDeps):Promise<{binding:Binding;token:string}|null>{
  const token=tokenFor(c);
  if(!token||!admin(c.user)||!await live(d,token,c.user.id))return null;
  return {token,binding:Object.freeze({actorId:c.user.id,sessionHash:createHash('sha256').update(token).digest('hex')})};
}
function reviewKey(x:unknown):TariffApprovalReview|null{
  if(!record(x)||!exact(x,['settingsAuditId','pricingDigest','lastDecisionId'])||
    !consultTariffAuditId(x.settingsAuditId)||!digest(x.pricingDigest)||
    !(x.lastDecisionId===null||consultTariffAuditId(x.lastDecisionId)))return null;
  return Object.freeze({settingsAuditId:x.settingsAuditId,pricingDigest:x.pricingDigest,lastDecisionId:x.lastDecisionId});
}
export async function reviewConsultTariffHttp(c:Ctx,d:TariffAdminHttpDeps):Promise<TariffAdminReview|{kind:'unavailable'}>{
  if(!secure(c,d)||!record(c.body)||!exact(c.body,[]))return unavailable();
  try{
    const s=await bind(c,d);
    if(!s||await d.reserve(s.binding,'review')!==true)return unavailable();
    const result=await d.service.read(s.binding);
    if(!result||!await live(d,s.token,s.binding.actorId))return unavailable();
    return result;
  }catch{return unavailable();}
}
function secure(c:Ctx,d:TariffAdminHttpDeps):boolean{
  try{return typeof d.secureRequest==='function'&&d.secureRequest(c)===true;}catch{return false;}
}
/** Password body and response grant must never be logged or persisted by
 * request middleware. No SMS, password reset, new session or decision here. */
export async function confirmConsultTariffHttp(c:Ctx,d:TariffAdminHttpDeps):Promise<{kind:'confirmation';confirmation:string}|{kind:'unavailable'}>{
  if(!secure(c,d)||typeof d.confirmation?.issue!=='function')return unavailable();
  const b:unknown=c.body;
  if(!record(b)||!exact(b,['review','decision','confirmed','password'])||b.confirmed!==true||
     !(b.decision==='approve'||b.decision==='revoke')||typeof b.password!=='string'||!b.password.length||b.password.length>128)return unavailable();
  const review=reviewKey(b.review);if(!review)return unavailable();
  const decision=b.decision,password=b.password;
  try{
    const s=await bind(c,d);
    if(!s||await d.reserve(s.binding,'confirmation')!==true)return unavailable();
    const current=await d.service.read(s.binding);
    if(!current||current.review.settingsAuditId!==review.settingsAuditId||
       current.review.pricingDigest!==review.pricingDigest||current.review.lastDecisionId!==review.lastDecisionId||
       !(decision==='approve'?current.canApprove:current.canRevoke)||
       !await live(d,s.token,s.binding.actorId))return unavailable();
    const confirmation=await d.confirmation.issue(s.binding,review,decision,password);
    if(!confirmationOK(confirmation)||confirmation===s.token||!await live(d,s.token,s.binding.actorId))return unavailable();
    return {kind:'confirmation',confirmation};
  }catch{return unavailable();}
}
export async function decideConsultTariffHttp(c:Ctx,d:TariffAdminHttpDeps):Promise<DecisionResponse>{
  if(!secure(c,d))return unavailable();
  const b:unknown=c.body;
  if(!record(b)||!exact(b,['review','decision','confirmed','confirmation'])||b.confirmed!==true||
     !(b.decision==='approve'||b.decision==='revoke')||!confirmationOK(b.confirmation))return unavailable();
  const review=reviewKey(b.review);
  if(!review)return unavailable();
  const decision=b.decision,confirmation=b.confirmation;
  let attempted=false;
  try{
    const s=await bind(c,d);
    if(!s||await d.reserve(s.binding,'decision')!==true||!await live(d,s.token,s.binding.actorId))return unavailable();
    // Never use the session bearer itself as the independent confirmation.
    if(confirmation===s.token)return unavailable();
    attempted=true;
    // The writer redeems the grant inside its own audit transaction.
    const result=await d.service.decide(s.binding,review,decision,confirmation);
    if(!await live(d,s.token,s.binding.actorId))return unknown();
    if(result?.kind!=='recorded'||result.decision!==decision||typeof result.revision!=='string'||!result.revision.startsWith('consult-audit:'))return unknown();
    const id=result.revision.slice('consult-audit:'.length);
    if(!consultTariffAuditId(id)||BigInt(id)<=BigInt(review.settingsAuditId)||
       (review.lastDecisionId!==null&&BigInt(id)<=BigInt(review.lastDecisionId)))return unknown();
    return {kind:'recorded',decision,revision:result.revision};
  }catch{return attempted?unknown():unavailable();}
}
/** Candidate only, no production mounting. The service must be wired with
 * the transaction-bound confirmation provider before enabling decisions. */
export function registerConsultTariffAdminRoutes(r:Router,d:TariffAdminHttpDeps,c:{enabled?:boolean;decisionEnabled?:boolean;production:boolean;sandbox:boolean;pg:boolean}){
  if(c.enabled!==true||c.production!==true||c.sandbox!==false||c.pg!==true||
    typeof d.auth?.authenticate!=='function'||typeof d.service?.read!=='function'||typeof d.reserve!=='function'||
    typeof d.secureRequest!=='function')return;
  r.post(TARIFF_ADMIN_REVIEW_PATH,['admin'],(ctx:Ctx)=>reviewConsultTariffHttp(ctx,d));
  if(c.decisionEnabled===true&&typeof d.service.decide==='function'&&typeof d.confirmation?.issue==='function'){
    r.post(TARIFF_ADMIN_CONFIRM_PATH,['admin'],(ctx:Ctx)=>confirmConsultTariffHttp(ctx,d));
    r.post(TARIFF_ADMIN_DECISION_PATH,['admin'],(ctx:Ctx)=>decideConsultTariffHttp(ctx,d));
  }
}
