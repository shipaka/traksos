import { createHash } from 'node:crypto';
import type { AuthUser, Ctx, Router } from './router.ts';
import type { ConsultScope, ConsultQuote, ConsultConsent } from '../domain/consultSpecialtyQuote.ts';
import type { ConsumeResult } from '../services/consultSpecialtyQuoteStore.ts';

export const CONSULT_QUOTE_PATH='/api/consult/specialty/quote';
export const CONSULT_CONSENT_PATH='/api/consult/specialty/consent';
export const CONSULT_RECEIPT_PATH='/api/consult/specialty/receipt';
type Binding=Readonly<{scope:ConsultScope;sessionHash:string}>;
type QuoteResponse={kind:'unavailable'}|{kind:'quote';quoteId:string;vehicleId:string|null;specialty:string;tariffRevision:string;total:number;issuedAt:number;expiresAt:number};
type ConsentResponse={kind:'unavailable'|'unknown'}|{kind:'recorded';orderId:string};
export interface ConsultQuoteHttpDeps {
  auth:{authenticate(token:string):Promise<AuthUser|null>};
  /** Shared persistent global/actor/session limits, separate operation lanes. */
  reserve(binding:Binding,operation:'issue'|'consent'|'receipt'):Promise<boolean>;
  issue(binding:Binding,specialty:string):Promise<ConsultQuote|null>;
  /** Must compose B–E with the real canonical order path, including payment
   * method, separately approved exact order terms bound to the quote, idempotency,
   * and durable post-commit handoff.
   * Do not enable until all those integration gates are implemented. */
  consume?: (binding:Binding,consent:ConsultConsent)=>Promise<ConsumeResult>;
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

export async function consentConsultQuoteHttp(c:Ctx,d:ConsultQuoteHttpDeps):Promise<ConsentResponse>{
  const b:unknown=c.body;
  if(!d.consume||!record(b)||!exact(b,['vehicleId','quoteId','specialty','tariffRevision','total','accepted'])||
      !(b.vehicleId===null||uuid(b.vehicleId))||!uuid(b.quoteId)||!specialty(b.specialty)||
      !revision(b.tariffRevision)||!amount(b.total)||b.accepted!==true)return unavailable();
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
    const result=await d.consume(session.binding,consent);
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
  config:{enabled?:boolean;consentEnabled?:boolean;receiptEnabled?:boolean;production:boolean;sandbox:boolean;pg:boolean}){
  if(config.enabled!==true||config.production!==true||config.sandbox!==false||config.pg!==true)return;
  r.post(CONSULT_QUOTE_PATH,['client','driver'],(c:Ctx)=>issueConsultQuoteHttp(c,d));
  if(config.consentEnabled===true&&d.consume)
    r.post(CONSULT_CONSENT_PATH,['client','driver'],(c:Ctx)=>consentConsultQuoteHttp(c,d));
  if(config.receiptEnabled===true&&d.receipt)
    r.post(CONSULT_RECEIPT_PATH,['client','driver'],(c:Ctx)=>receiptConsultQuoteHttp(c,d));
}
