import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type Router,type Ctx} from './router.ts';
import {liveLeaseCalendarOwner,type LeaseCalendarSession} from '../services/fleetLeaseCalendar.ts';
import {readLeaseReminderPreferences,saveLeaseReminderPreferences,
  type LeasePreferenceAuthority,type LeasePreferenceScope,type LeasePreferenceView,
  type LeasePreferenceCommand} from '../services/fleetLeaseReminderPreferences.ts';

import type {LeasePreferenceCapabilityBinding,createFleetLeasePreferenceCapability} from '../services/fleetLeasePreferenceCapability.ts';

export interface LeasePreferenceIntentAuthority {
  // Independently issued short-lived opaque edit intent bound to exact caller
  // session, scope epoch and visible revision (including null). Never log it.
  issue(caller:LeaseCalendarSession,scope:LeasePreferenceScope,revision:string|null):Promise<string|null>;
  // Must independently validate expiry, session, current authority and exact
  // revision binding. Never reinterpret an old intent in a new scope.
  resolve(caller:LeaseCalendarSession,intent:string,revision:string|null):Promise<LeasePreferenceScope|null>;
  // Pure check of original request binding and freshness under writer locks.
  // No I/O, no nested transaction and no substitute for canonical authority.
  verifyBound(caller:LeaseCalendarSession,scope:LeasePreferenceScope,intent:string,revision:string|null):boolean;
}
export type LeasePreferenceRouteOptions={
  enabled?:boolean;allowProduction?:()=>boolean;authority?:LeasePreferenceAuthority;
  intents?:LeasePreferenceIntentAuthority;
  capability?:Pick<ReturnType<typeof createFleetLeasePreferenceCapability>,'matches'>;
  budget?:{consume(actorId:string,operation:'lease-preference-read'|'lease-preference-write'):Promise<boolean>};
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(v);
const sameScope=(a:LeasePreferenceScope,b:LeasePreferenceScope)=>a.organizationId===b.organizationId&&
  a.authorityEpoch===b.authorityEpoch&&a.recipientId===b.recipientId;
const sameValue=(a:LeasePreferenceView,b:LeasePreferenceView)=>a.revision===b.revision&&a.enabled===b.enabled&&
  JSON.stringify(a.leadDays)===JSON.stringify(b.leadDays);
function identity(c:Ctx):LeaseCalendarSession{
  const u=c.user,h=c.req.headers.authorization;
  if(!u||!uuid(u.id)||u.status!=='active'||u.owner_id!==null||!Array.isArray(u.roles)||
    u.roles.length!==1||u.roles[0]!=='client'||typeof h!=='string'||
    !/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(h))throw forbidden();
  return {actorId:u.id,sessionHash:createHash('sha256').update(h.slice(7)).digest('hex')};
}
// A binding is a scope fence, not a credential or a server-enforced TTL.
function requestBinding(c:Ctx):LeasePreferenceCapabilityBinding{
  const raw=c.req.headers['x-traksos-lease-binding'];
  if(typeof raw!=='string'||!/^[0-9a-f]{64}\.[0-9a-f]{64}$/.test(raw))
    throw bad('lease_preference_binding','Обновите настройки');
  const [sessionEpoch,scopeEpoch]=raw.split('.');
  return Object.freeze({sessionEpoch:sessionEpoch!,scopeEpoch:scopeEpoch!});
}
export function parseLeasePreferenceEdit(body:unknown):{intent:string;command:LeasePreferenceCommand}{
  if(!body||typeof body!=='object'||Array.isArray(body))throw bad('lease_preference_edit');
  const o=body as Record<string,unknown>,keys=Object.keys(o);
  if(keys.length!==4||!keys.every(k=>['intent','expectedRevision','enabled','leadDays'].includes(k))||
    !opaque(o.intent)||!(o.expectedRevision===null||uuid(o.expectedRevision))||
    typeof o.enabled!=='boolean'||!Array.isArray(o.leadDays)||o.leadDays.length>12||
    !o.leadDays.every(n=>Number.isInteger(n)&&n>=0&&n<=366)||
    new Set(o.leadDays).size!==o.leadDays.length||(o.enabled?o.leadDays.length===0:o.leadDays.length!==0))
    throw bad('lease_preference_edit','Проверьте сроки напоминаний');
  return {intent:o.intent,command:{expectedRevision:o.expectedRevision,enabled:o.enabled,
    leadDays:[...o.leadDays].sort((a,b)=>a-b)}};
}
/** Default-off unmounted registrar. Real independent intent authority, canonical
 * scope locks and durable operation-specific budget are mandatory. */
export function registerFleetLeaseReminderPreferenceRoutes(r:Router,db:Db,o:LeasePreferenceRouteOptions={}){
  if(o.enabled!==true)return;
  if(db.driver!=='pg'||typeof o.allowProduction!=='function'||typeof o.authority?.lock!=='function'||
    typeof o.authority?.stillCurrent!=='function'||typeof o.intents?.issue!=='function'||
    typeof o.intents?.resolve!=='function'||typeof o.intents?.verifyBound!=='function'||
    typeof o.capability?.matches!=='function'||typeof o.budget?.consume!=='function')
    throw Error('Lease preference HTTP dependencies unavailable');
  const allow=o.allowProduction,authority=o.authority,intents=o.intents,budget=o.budget,capability=o.capability;
  const matches=(c:LeaseCalendarSession,s:LeasePreferenceScope,b:LeasePreferenceCapabilityBinding)=>
    allow()===true&&capability.matches(c,s,b)===true;
  // Reuse the canonical lock order. Reject a mismatched scope before any
  // preference row is read, and check again at the existing final fence.
  function bound(b:LeasePreferenceCapabilityBinding):LeasePreferenceAuthority{
    return {
      async lock(q,c){const s=await authority.lock(q,c);return s&&matches(c,s,b)?s:null;},
      async stillCurrent(q,c,s){return matches(c,s,b)&&await authority.stillCurrent(q,c,s)===true&&matches(c,s,b);}
    };
  }
  function gate(){if(allow()!==true)throw forbidden();}
  async function live(c:LeaseCalendarSession){if(!await liveLeaseCalendarOwner(db,c))throw forbidden();}
  async function begin(c:Ctx,op:'lease-preference-read'|'lease-preference-write'){
    gate();const who=identity(c);
    if(c.query.toString()!=='')throw bad('lease_preference_query');
    const binding=requestBinding(c);
    await live(who);gate();
    if(await budget.consume(who.actorId,op)!==true)throw new HttpError(429,'lease_preference_budget');
    gate();return {who,binding};
  }
  const path='/api/fleet/lease-reminder-preferences';
  if(r.match('GET',path)||r.match('POST',path))throw Error('lease preference route collision');
  r.get(path,true,async(c:Ctx)=>{
    if(c.rawBody!==''||(c.body!=null&&Object.keys(c.body).length>0))throw bad('lease_preference_query');
    const {who,binding}=await begin(c,'lease-preference-read'),scoped=bound(binding);
    const first=await readLeaseReminderPreferences(db,who,scoped);
    if(!first)throw forbidden();
    const intent=await intents.issue({...who},{...first.scope},first.value.revision);
    if(!opaque(intent))throw new HttpError(503,'lease_preference_unavailable');
    const latest=await readLeaseReminderPreferences(db,who,scoped);
    if(!latest||!sameScope(latest.scope,first.scope)||!sameValue(latest.value,first.value))
      throw new HttpError(409,'lease_preference_refresh','Обновите настройки');
    await live(who);gate();
    if(!matches(who,latest.scope,binding))throw forbidden();
    return {value:latest.value,intent};
  });
  r.post(path,true,async(c:Ctx)=>{
    if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>4096)throw bad('lease_preference_edit');
    const {who,binding}=await begin(c,'lease-preference-write'),scoped=bound(binding);
    const {intent,command}=parseLeasePreferenceEdit(c.body);
    const scope=await intents.resolve({...who},intent,command.expectedRevision);
    if(!scope||scope.recipientId!==who.actorId||!matches(who,scope,binding))throw forbidden();
    gate();
    const result=await saveLeaseReminderPreferences(db,who,{...scope},command,scoped,
      (actor,lockedScope,revision)=>matches(actor,lockedScope,binding)&&intents.verifyBound(actor,lockedScope,intent,revision)===true);
    // Once dispatched, a failure is not proof of rollback. Read again before
    // any subsequent edit; never automatically retry against a new revision.
    if(result.status==='unavailable')throw new HttpError(503,'lease_preference_unconfirmed','Обновите настройки перед повтором');
    const latest=await readLeaseReminderPreferences(db,who,scoped);
    if(!latest||!sameScope(latest.scope,scope)||!sameValue(latest.value,result.value))
      throw new HttpError(409,'lease_preference_refresh','Обновите настройки перед повтором');
    await live(who);gate();
    if(!matches(who,latest.scope,binding))throw forbidden();
    return {status:result.status,value:latest.value};
  });
}
