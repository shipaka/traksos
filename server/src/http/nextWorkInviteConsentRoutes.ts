import {createHash} from 'node:crypto';
import type {AuthUser,Ctx,Router} from './router.ts';
import type {InviteConsentActor,InviteConsentIntent,InviteConsentReadResult,InviteConsentResult} from '../services/nextWorkInviteConsent.ts';

export const NEXT_WORK_CONSENT_PATH='/api/performer/next-work-consent';
type Lane='read'|'enable'|'withdraw';
export interface InviteConsentHttpDeps{
  auth:{authenticate(token:string):Promise<AuthUser|null>};
  reader:{read(actor:InviteConsentActor):Promise<InviteConsentReadResult>};
  writer:{change(actor:InviteConsentActor,intent:InviteConsentIntent):Promise<InviteConsentResult>};
  /** Separate durable actor/session budgets, with a protected withdrawal lane.
   * Do not use the hint rollout flag to deny withdrawal admission. */
  budget:{reserve(actor:InviteConsentActor,lane:Lane):Promise<boolean>};
}
const unknown=()=>({kind:'unknown'} as const);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const version=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(x);
const rev=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const master=(u:AuthUser|null,id:string)=>u?.id===id&&u.status==='active'&&Array.isArray(u.roles)&&u.roles.includes('master')&&!u.roles.includes('admin')&&!u.roles.includes('moderator')&&u.owner_id===null;
function exactIntent(x:unknown):InviteConsentIntent|null{
  if(!x||typeof x!=='object'||Array.isArray(x))return null;
  const r=x as Record<string,unknown>;
  if(Object.keys(r).length!==3||!['enabled','expectedRevision','termsVersion'].every(k=>Object.hasOwn(r,k))||
    typeof r.enabled!=='boolean'||!rev(r.expectedRevision)||r.expectedRevision>=Number.MAX_SAFE_INTEGER||
    !version(r.termsVersion))return null;
  return Object.freeze({enabled:r.enabled,expectedRevision:r.expectedRevision,termsVersion:r.termsVersion});
}
function credential(c:Ctx):{token:string;actor:InviteConsentActor}|null{
  if(!c.user||!uuid(c.user.id)||!master(c.user,c.user.id)||c.query.toString()!==''||
    typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody,'utf8')>1024)return null;
  const h=c.req.headers.authorization;
  const token=typeof h==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(h)?.[1]:undefined;
  if(!token)return null;
  const bytes=Buffer.from(token,'base64url');
  if(bytes.length!==32||bytes.toString('base64url')!==token)return null;
  return {token,actor:Object.freeze({performerId:c.user.id,sessionHash:createHash('sha256').update(token).digest('hex')})};
}
function projectRead(r:InviteConsentReadResult):InviteConsentReadResult{
  if(r.kind!=='current'||typeof r.enabled!=='boolean'||typeof r.effective!=='boolean'||
    typeof r.canEnable!=='boolean'||!rev(r.revision)||!version(r.termsVersion)||
    (r.revision===0?(r.enabled||r.acceptedTermsVersion!==null):!version(r.acceptedTermsVersion))||
    r.effective!==(r.enabled&&r.canEnable&&r.acceptedTermsVersion===r.termsVersion))return unknown();
  return {kind:'current',enabled:r.enabled,effective:r.effective,revision:r.revision,
    termsVersion:r.termsVersion,acceptedTermsVersion:r.acceptedTermsVersion,canEnable:r.canEnable};
}
export async function readInviteConsent(c:Ctx,d:InviteConsentHttpDeps):Promise<InviteConsentReadResult>{
  if(c.rawBody!=='')return unknown();
  const x=credential(c);if(!x)return unknown();
  try{
    if(!master(await d.auth.authenticate(x.token),x.actor.performerId)||
      await d.budget.reserve(x.actor,'read')!==true)return unknown();
    const r=projectRead(await d.reader.read(x.actor));
    return master(await d.auth.authenticate(x.token),x.actor.performerId)?r:unknown();
  }catch{return unknown();}
}
export async function changeInviteConsent(c:Ctx,d:InviteConsentHttpDeps):Promise<InviteConsentResult>{
  const x=credential(c),i=exactIntent(c.body);if(!x||!i)return unknown();
  try{
    if(!master(await d.auth.authenticate(x.token),x.actor.performerId)||
      await d.budget.reserve(x.actor,i.enabled?'enable':'withdraw')!==true)return unknown();
    const r=await d.writer.change(x.actor,i);
    if(!master(await d.auth.authenticate(x.token),x.actor.performerId))return unknown();
    if(r.kind==='conflict')return {kind:'conflict'};
    if(r.kind!=='saved'||r.enabled!==i.enabled||r.revision!==i.expectedRevision+1||
      r.termsVersion!==i.termsVersion)return unknown();
    return {kind:'saved',enabled:i.enabled,revision:r.revision,termsVersion:i.termsVersion};
  }catch{return unknown();}
}
/** Not mounted. The schema-ready flag does not imply recommendation rollout.
 * GET and POST must remain usable for review/withdrawal when hints are off. */
export function registerNextWorkInviteConsentRoutes(r:Router,d:InviteConsentHttpDeps,
  config:{schemaReady?:boolean;enabled?:boolean;production:boolean;sandbox:boolean}){
  if(config.schemaReady!==true||config.enabled!==true||config.production!==true||config.sandbox!==false)return;
  r.get(NEXT_WORK_CONSENT_PATH,['master'],(c:Ctx)=>readInviteConsent(c,d));
  r.post(NEXT_WORK_CONSENT_PATH,['master'],(c:Ctx)=>changeInviteConsent(c,d));
}
