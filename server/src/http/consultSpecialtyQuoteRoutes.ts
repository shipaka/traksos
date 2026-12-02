import { createHash } from 'node:crypto';
import type { AuthUser, Ctx, Router } from './router.ts';
import type { ConsultScope, ConsultQuote, ConsultConsent } from '../domain/consultSpecialtyQuote.ts';
import type { PendingProof } from '../services/consultSpecialtyPending.ts';
import type { ConsumeResult } from '../services/consultSpecialtyQuoteStore.ts';
import {decodeConsultTermsDraft,decodeConsultTermsSnapshot,type ConsultTermsDraft,type ConsultTermsReview} from '../domain/consultSpecialtyTerms.ts';

export const CONSULT_QUOTE_PATH='/api/consult/specialty/quote';
export const CONSULT_TERMS_PATH='/api/consult/specialty/terms';
export const CONSULT_CAPABILITY_PATH='/api/consult/specialty/capability';
export const CONSULT_CONSENT_PATH='/api/consult/specialty/consent';
export const CONSULT_RECEIPT_PATH='/api/consult/specialty/receipt';
export const CONSULT_PENDING_RESERVE_PATH='/api/consult/specialty/pending/reserve';
export const CONSULT_PENDING_READ_PATH='/api/consult/specialty/pending/read';
type Principal=Readonly<{actorId:string;clientId:string}>;
type PrincipalBinding=Readonly<{scope:Principal;sessionHash:string}>;
type Binding=Readonly<{scope:ConsultScope;sessionHash:string}>;
type QuoteResponse={kind:'unavailable'}|{kind:'quote';quoteId:string;vehicleId:string|null;specialty:string;tariffRevision:string;total:number;issuedAt:number;expiresAt:number};
type ConsentResponse={kind:'unavailable'|'unknown'}|{kind:'recorded';orderId:string};
export interface ConsultQuoteHttpDeps {
  auth:{authenticate(token:string):Promise<AuthUser|null>};
  /** Shared persistent global/actor/session limits, separate operation lanes. */
  reserve(binding:Binding,operation:'issue'|'consent'|'receipt'|'pending_reserve'):Promise<boolean>;
  issue(binding:Binding,specialty:string):Promise<ConsultQuote|null>;
  /** Review only; no pending reservation, order or payment creation. Shares issue admission. */
  prepareTerms?:(binding:Binding,quoteId:string,draft:ConsultTermsDraft)=>Promise<ConsultTermsReview|null>;
  capability?:(binding:Binding)=>Promise<{specialties:readonly string[];clientOfferId:string;privacyOfferId:string}|null>;
  /** Must compose B–E with the real canonical order path, including payment
   * method, separately approved exact order terms bound to the quote, idempotency,
   * and durable post-commit handoff.
   * Do not enable until all those integration gates are implemented. */
  consume?: (binding:Binding,consent:ConsultConsent,termsRevision:string)=>Promise<ConsumeResult>;
  /** Must compose K and L with the same independent terms provider. */
  reservePending?: (binding:Binding,consent:ConsultConsent,termsRevision:string)=>Promise<boolean>;
  /** Actor/session/global admission before looking up any vehicle or proof. */
  reservePendingRead?: (binding:PrincipalBinding)=>Promise<boolean>;
  /** K must verify live canonical vehicle, employer and session in its tx. */
  readPending?: (binding:PrincipalBinding)=>Promise<PendingProof|null>;
  receipt?: (binding:Binding,consent:ConsultConsent)=>Promise<import('../services/consultSpecialtyReceipt.ts').ConsultReceipt>;
  now:()=>number;
}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const specialty=(x:unknown):x is string=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(x);
const revision=(x:unknown):x is string=>typeof x==='string'&&x.length<=128&&!!x.trim();
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>0&&x<=2147483647;
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(b:Record<string,unknown>,keys:string[])=>Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
const unavailable=()=>({kind:'unavailable'} as const);
const unknown=()=>({kind:'unknown'} as const);

function principalFor(u:AuthUser|null):Principal|null {
  if(!u||!uuid(u.id)||u.status!=='active'||!Array.isArray(u.roles)||u.roles.length!==1)return null;
  if(u.roles[0]==='client'&&u.owner_id===null)return {actorId:u.id,clientId:u.id};
  if(u.roles[0]==='driver'&&uuid(u.owner_id)&&u.owner_id!==u.id)return {actorId:u.id,clientId:u.owner_id};
  return null;
}
function samePrincipal(a:Principal|null,b:Principal):boolean{
  return !!a&&a.actorId===b.actorId&&a.clientId===b.clientId;
}
function scopeFor(u:AuthUser|null,vehicleId:string|null):ConsultScope|null {
  if(!u||!uuid(u.id)||u.status!=='active'||!Array.isArray(u.roles)||u.roles.length!==1)return null;
  if(u.roles[0]==='client'&&u.owner_id===null)return {clientId:u.id,actorId:u.id,vehicleId};
  if(u.roles[0]==='driver'&&uuid(u.owner_id)&&u.owner_id!==u.id&&vehicleId!==null)
    return {clientId:u.owner_id,actorId:u.id,vehicleId};
  return null;
}
function same(a:ConsultScope|null,b:ConsultScope):boolean{
  return !!a&&a.actorId===b.actorId&&a.clientId===b.clientId&&a.vehicleId===b.vehicleId;
}
function tokenFor(c:Ctx):string|null{
  if(c.query.toString()!==''||typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody,'utf8')>2048)return null;
  const h=c.req.headers.authorization;
  const m=typeof h==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(h):null;
  if(!m)return null;
  const token=m[1], bytes=Buffer.from(token,'base64url');
  return bytes.length===32&&bytes.toString('base64url')===token?token:null;
}
async function bindingFor(c:Ctx,d:ConsultQuoteHttpDeps,vehicleId:string|null):Promise<{binding:Binding;token:string}|null>{
  const token=tokenFor(c), scope=scopeFor(c.user,vehicleId);
  if(!token||!scope||!same(scopeFor(await d.auth.authenticate(token),vehicleId),scope))return null;
  return {token,binding:Object.freeze({scope:Object.freeze(scope),sessionHash:createHash('sha256').update(token).digest('hex')})};
}
async function live(d:ConsultQuoteHttpDeps,token:string,scope:ConsultScope){
  return same(scopeFor(await d.auth.authenticate(token),scope.vehicleId),scope);
}

export async function readConsultCapabilityHttp(c:Ctx,d:ConsultQuoteHttpDeps){
  const b:unknown=c.body;
  if(!d.capability||!record(b)||!exact(b,['vehicleId'])||!(b.vehicleId===null||uuid(b.vehicleId)))return unavailable();
  try{
    const s=await bindingFor(c,d,b.vehicleId);
    if(!s||await d.reserve(s.binding,'issue')!==true)return unavailable();
    const result=await d.capability(s.binding);
    if(!result||!Array.isArray(result.specialties)||!result.specialties.length||result.specialties.length>100||
       !result.specialties.every(specialty)||new Set(result.specialties).size!==result.specialties.length||
       !uuid(result.clientOfferId)||!uuid(result.privacyOfferId)||result.clientOfferId===result.privacyOfferId||
       !await live(d,s.token,s.binding.scope))return unavailable();
    return {kind:'preview' as const,vehicleId:b.vehicleId,specialties:[...result.specialties],clientOfferId:result.clientOfferId,privacyOfferId:result.privacyOfferId};
  }catch{return unavailable();}
}

export async function issueConsultQuoteHttp(c:Ctx,d:ConsultQuoteHttpDeps):Promise<QuoteResponse>{
  const b:unknown=c.body;
  if(!record(b)||!exact(b,['vehicleId','specialty'])||
      !(b.vehicleId===null||uuid(b.vehicleId))||!specialty(b.specialty))return unavailable();
  try{
    const started=d.now();
    if(!time(started))return unavailable();
    const session=await bindingFor(c,d,b.vehicleId);
    if(!session||await d.reserve(session.binding,'issue')!==true)return unavailable();
    const q=await d.issue(session.binding,b.specialty);
    if(!q||!uuid(q.id)||!same(q.scope,session.binding.scope)||q.specialty!==b.specialty||
       !revision(q.tariffRevision)||!amount(q.total)||!time(q.issuedAt)||!time(q.expiresAt)||
       q.expiresAt<=q.issuedAt||q.expiresAt-q.issuedAt>300000)return unavailable();
    if(!await live(d,session.token,session.binding.scope))return unavailable();
    const finished=d.now();
    if(!time(finished)||finished<started||finished>=q.expiresAt||q.issuedAt>finished)return unavailable();
    return {kind:'quote',quoteId:q.id,vehicleId:session.binding.scope.vehicleId,specialty:q.specialty,
      tariffRevision:q.tariffRevision,total:q.total,issuedAt:q.issuedAt,expiresAt:q.expiresAt};
  }catch{return unavailable();}
}

export async function prepareConsultTermsHttp(c:Ctx,d:ConsultQuoteHttpDeps){
  const b:unknown=c.body;
  if(!d.prepareTerms||!record(b)||!exact(b,['vehicleId','quoteId','draft'])||
    !(b.vehicleId===null||uuid(b.vehicleId))||!uuid(b.quoteId))return unavailable();
  const draft=decodeConsultTermsDraft(b.draft);if(!draft)return unavailable();
  const vehicle=b.vehicleId,id=b.quoteId;
  try{
    const started=d.now();if(!time(started))return unavailable();
    const s=await bindingFor(c,d,vehicle);
    if(!s||await d.reserve(s.binding,'issue')!==true||!await live(d,s.token,s.binding.scope))return unavailable();
    const result=await d.prepareTerms(s.binding,id,draft);
    const review=decodeConsultTermsSnapshot(result?.terms);
    if(!review||review.revision!==result?.revision)return unavailable();
    const t=review.terms;
    if(t.quoteId!==id||!same(t.scope,s.binding.scope)||t.description!==draft.description||t.problem!==draft.problem||
      t.paymentMethod!==draft.paymentMethod||!await live(d,s.token,s.binding.scope))return unavailable();
    const finished=d.now();
    if(!time(finished)||finished<started||finished<t.issuedAt||finished>=t.expiresAt)return unavailable();
    // Do not expose actor/employer IDs, payment policy internals or legal digest.
    return {kind:'terms' as const,termsRevision:review.revision,quoteId:t.quoteId,vehicleId:t.scope.vehicleId,
      specialty:t.specialty,tariffRevision:t.tariffRevision,total:t.total,issuedAt:t.issuedAt,expiresAt:t.expiresAt,
      description:t.description,problem:t.problem,paymentMethod:t.paymentMethod,vehicle:t.vehicle,
      clientOfferId:t.offers.clientOfferId,privacyOfferId:t.offers.privacyOfferId};
  }catch{return unavailable();}
}

function reservedBody(b:unknown):b is Record<string,unknown>&{vehicleId:string|null;quoteId:string;specialty:string;tariffRevision:string;total:number;accepted:true;termsRevision:string}{
  return record(b)&&exact(b,['vehicleId','quoteId','specialty','tariffRevision','total','accepted','termsRevision'])&&
    (b.vehicleId===null||uuid(b.vehicleId))&&uuid(b.quoteId)&&specialty(b.specialty)&&revision(b.tariffRevision)&&
    amount(b.total)&&b.accepted===true&&revision(b.termsRevision);
}
function pendingReady(d:ConsultQuoteHttpDeps):boolean{
  return typeof d.reservePending==='function'&&typeof d.reservePendingRead==='function'&&typeof d.readPending==='function';
}
function proofFor(raw:unknown,p:Principal):PendingProof|null{
  if(!record(raw)||!exact(raw,['scope','body'])||!record(raw.scope)||!exact(raw.scope,['actorId','clientId'])||
    raw.scope.actorId!==p.actorId||raw.scope.clientId!==p.clientId||!record(raw.body))return null;
  const b=raw.body;
  if(!exact(b,['vehicleId','quoteId','specialty','tariffRevision','total','accepted'])||
    !(b.vehicleId===null||uuid(b.vehicleId))||(p.actorId!==p.clientId&&b.vehicleId===null)||
    !uuid(b.quoteId)||!specialty(b.specialty)||!revision(b.tariffRevision)||!amount(b.total)||b.accepted!==true)return null;
  return {scope:{...p},body:{vehicleId:b.vehicleId,quoteId:b.quoteId,specialty:b.specialty,tariffRevision:b.tariffRevision,total:b.total,accepted:true}};
}
export async function reserveConsultPendingHttp(c:Ctx,d:ConsultQuoteHttpDeps):Promise<{kind:'reserved'|'unknown'}>{
  const b:unknown=c.body;
  if(!pendingReady(d)||!d.reservePending||!reservedBody(b))return unknown();
  const vehicle=b.vehicleId,terms=b.termsRevision;
  const consent:ConsultConsent=Object.freeze({quoteId:b.quoteId,specialty:b.specialty,tariffRevision:b.tariffRevision,total:b.total,accepted:true});
  try{
    const started=d.now();if(!time(started))return unknown();
    const session=await bindingFor(c,d,vehicle);
    if(!session||await d.reserve(session.binding,'pending_reserve')!==true||
       !await live(d,session.token,session.binding.scope))return unknown();
    if(await d.reservePending(session.binding,consent,terms)!==true)return unknown();
    if(!await live(d,session.token,session.binding.scope))return unknown();
    const finished=d.now();
    return time(finished)&&finished>=started?{kind:'reserved'}:unknown();
  }catch{return unknown();}
}
/** Empty-body principal lookup. No client-supplied actor, employer or vehicle.
 * A missing or malformed proof never means the previous request did not commit. */
export async function readConsultPendingHttp(c:Ctx,d:ConsultQuoteHttpDeps):Promise<{kind:'unknown'}|{kind:'pending';proof:PendingProof}>{
  if(!pendingReady(d)||!d.reservePendingRead||!d.readPending||!record(c.body)||!exact(c.body,[]))return unknown();
  try{
    const started=d.now(),token=tokenFor(c),p=principalFor(c.user);
    if(!time(started)||!token||!p||!samePrincipal(principalFor(await d.auth.authenticate(token)),p))return unknown();
    const binding=Object.freeze({scope:Object.freeze(p),sessionHash:createHash('sha256').update(token).digest('hex')});
    if(await d.reservePendingRead(binding)!==true||!samePrincipal(principalFor(await d.auth.authenticate(token)),p))return unknown();
    const proof=proofFor(await d.readPending(binding),p);
    if(!proof||!await live(d,token,{...p,vehicleId:proof.body.vehicleId}))return unknown();
    const finished=d.now();
    return time(finished)&&finished>=started?{kind:'pending',proof}:unknown();
  }catch{return unknown();}
}

export async function consentConsultQuoteHttp(c:Ctx,d:ConsultQuoteHttpDeps):Promise<ConsentResponse>{
  const b:unknown=c.body;
  if(!d.consume||!pendingReady(d)||!reservedBody(b))return unavailable();
  let attempted=false;
  try{
    const started=d.now();
    if(!time(started))return unavailable();
    const session=await bindingFor(c,d,b.vehicleId);
    if(!session||await d.reserve(session.binding,'consent')!==true||
       !await live(d,session.token,session.binding.scope))return unavailable();
    const consent:ConsultConsent=Object.freeze({quoteId:b.quoteId,specialty:b.specialty,
      tariffRevision:b.tariffRevision,total:b.total,accepted:true});
    attempted=true;
    const result=await d.consume(session.binding,consent,b.termsRevision);
    if(!await live(d,session.token,session.binding.scope))return unknown();
    const finished=d.now();
    if(!time(finished)||finished<started)return unknown();
    if(result?.status==='created'&&uuid(result.orderId))return {kind:'recorded',orderId:result.orderId};
    // requote may also mask a previously consumed quote after revocation.
    // already_used, malformed response or lost acknowledgement: never imply
    // absence of an order; a separate authorized receipt recovery is needed.
    return unknown();
  }catch{return attempted?unknown():unavailable();}
}

/** Explicit read only; never invokes consume or interprets absence as rollback. */
export async function receiptConsultQuoteHttp(c:Ctx,d:ConsultQuoteHttpDeps):Promise<ConsentResponse>{
  const b:unknown=c.body;
  if(!d.receipt||!record(b)||!exact(b,['vehicleId','quoteId','specialty','tariffRevision','total','accepted'])||
      !(b.vehicleId===null||uuid(b.vehicleId))||!uuid(b.quoteId)||!specialty(b.specialty)||
      !revision(b.tariffRevision)||!amount(b.total)||b.accepted!==true)return unknown();
  try{
    const started=d.now();
    if(!time(started))return unknown();
    const session=await bindingFor(c,d,b.vehicleId);
    if(!session||await d.reserve(session.binding,'receipt')!==true)return unknown();
    const result=await d.receipt(session.binding,Object.freeze({quoteId:b.quoteId,specialty:b.specialty,
      tariffRevision:b.tariffRevision,total:b.total,accepted:true}));
    if(result?.kind!=='recorded'||!uuid(result.orderId)||!await live(d,session.token,session.binding.scope))return unknown();
    const finished=d.now();
    if(!time(finished)||finished<started)return unknown();
    return {kind:'recorded',orderId:result.orderId};
  }catch{return unknown();}
}

/** Unmounted candidate. Explicit independent enable switches; the canonical
 * router handles no-store responses. Do not mount until parent dependencies
 * actually implement their documented gates. */
export function registerConsultSpecialtyQuoteRoutes(r:Router,d:ConsultQuoteHttpDeps,
  config:{enabled?:boolean;termsEnabled?:boolean;consentEnabled?:boolean;receiptEnabled?:boolean;pendingEnabled?:boolean;production:boolean;sandbox:boolean;pg:boolean}){
  if(config.enabled!==true||config.production!==true||config.sandbox!==false||config.pg!==true)return;
  r.post(CONSULT_QUOTE_PATH,['client','driver'],(c:Ctx)=>issueConsultQuoteHttp(c,d));
  if(config.termsEnabled===true&&typeof d.prepareTerms==='function')
    r.post(CONSULT_TERMS_PATH,['client','driver'],(c:Ctx)=>prepareConsultTermsHttp(c,d));
  if(config.pendingEnabled===true&&pendingReady(d)){
    r.post(CONSULT_PENDING_RESERVE_PATH,['client','driver'],(c:Ctx)=>reserveConsultPendingHttp(c,d));
    r.post(CONSULT_PENDING_READ_PATH,['client','driver'],(c:Ctx)=>readConsultPendingHttp(c,d));
    if(config.consentEnabled===true&&d.consume&&config.receiptEnabled===true&&d.receipt)
      r.post(CONSULT_CONSENT_PATH,['client','driver'],(c:Ctx)=>consentConsultQuoteHttp(c,d));
  }
  if(config.receiptEnabled===true&&d.receipt)
    r.post(CONSULT_RECEIPT_PATH,['client','driver'],(c:Ctx)=>receiptConsultQuoteHttp(c,d));
}
