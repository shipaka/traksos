import type {PreferenceEdit,PreferenceGrant} from './fleetLeaseReminderPreferenceEditor.ts';

export type TimedLeasePreferenceGrant={grant:PreferenceGrant;expiresAt:number};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const maxFreshMs=30_000;
const capabilityPath='/api/fleet/lease-reminder-capability';
const preferencePath='/api/fleet/lease-reminder-preferences';
const validGrant=(g:PreferenceGrant|null):g is PreferenceGrant=>!!g&&g.capability==='fleet_lease_reminder_owner'&&
  uuid(g.actorId)&&hex(g.sessionEpoch)&&hex(g.scopeEpoch)&&time(g.generation)&&g.canEdit===true;

export function sameLeasePreferenceGrant(a:PreferenceGrant,b:PreferenceGrant|null):boolean{
  return validGrant(a)&&validGrant(b)&&a.actorId===b.actorId&&a.sessionEpoch===b.sessionEpoch&&
    a.scopeEpoch===b.scopeEpoch&&a.generation===b.generation;
}

/** Parent supplies expected authenticated actor and a non-reused generation.
 * Subtract the entire observed request duration from the server's relative TTL.
 * No storage, clock conversion, or authority inferred from a bearer alone. */
export function decodeLeasePreferenceCapability(payload:unknown,actorId:string,generation:number,
  startedAt:number,receivedAt:number):TimedLeasePreferenceGrant|null{
  if(!uuid(actorId)||!time(generation)||!time(startedAt)||!time(receivedAt)||receivedAt<startedAt||
    !record(payload)||!exact(payload,['capability','actorId','sessionEpoch','scopeEpoch','canEdit','validForMs'])||
    payload.capability!=='fleet_lease_reminder_owner'||payload.actorId!==actorId||
    !hex(payload.sessionEpoch)||!hex(payload.scopeEpoch)||payload.canEdit!==true||
    !time(payload.validForMs)||payload.validForMs===0||payload.validForMs>maxFreshMs)return null;
  const expiresAt=startedAt+payload.validForMs;
  if(!time(expiresAt)||receivedAt>=expiresAt)return null;
  return {grant:{capability:'fleet_lease_reminder_owner',actorId,sessionEpoch:payload.sessionEpoch,
    scopeEpoch:payload.scopeEpoch,generation,canEdit:true},expiresAt};
}

export function liveLeasePreferenceGrant(lease:TimedLeasePreferenceGrant|null,now:number):PreferenceGrant|null{
  if(!lease||!validGrant(lease.grant)||!time(now)||!time(lease.expiresAt)||
    lease.expiresAt<=now||lease.expiresAt-now>maxFreshMs)return null;
  return {...lease.grant};
}

export type LeasePreferenceTransportDependencies={
  origin:string;apiBase:string;token:string;
  fetch:(url:string,options:RequestInit)=>Promise<Response>;
  now:()=>number;
  // Must include current bearer, authenticated actor, lifecycle and the
  // parent generation. For preferences also include exact live grant.
  isCurrent:()=>boolean;
};
function endpoint(d:LeasePreferenceTransportDependencies,path:string):string{
  const origin=new URL(d.origin),base=new URL(d.apiBase||d.origin,d.origin);
  if(origin.protocol!=='https:'||origin.origin!==d.origin||base.origin!==origin.origin||
    base.username||base.password||base.pathname!=='/'||base.search||base.hash)
    throw Error('lease preference origin unavailable');
  return origin.origin+path;
}
async function request(d:LeasePreferenceTransportDependencies,path:string,method:'GET'|'POST',
  grant?:PreferenceGrant,body?:PreferenceEdit):Promise<unknown>{
  if(typeof d.token!=='string'||!/^[A-Za-z0-9._~+\/=-]{1,512}$/.test(d.token)||d.isCurrent()!==true)
    throw Error('lease preference session unavailable');
  const url=endpoint(d,path),headers:Record<string,string>={authorization:'Bearer '+d.token,accept:'application/json'};
  if(grant){
    if(!validGrant(grant))throw Error('lease preference binding unavailable');
    headers['x-traksos-lease-binding']=grant.sessionEpoch+'.'+grant.scopeEpoch;
  }
  if(method==='POST')headers['content-type']='application/json';
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),method==='GET'?12_000:30_000);
  try{
    if(d.isCurrent()!==true)throw Error('lease preference session changed');
    const response=await d.fetch(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),
      credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:abort.signal});
    if(!response.ok||response.redirected||abort.signal.aborted||d.isCurrent()!==true)
      throw Error('lease preference response unavailable');
    const raw=await response.text();
    if(raw.length>16_384||abort.signal.aborted||d.isCurrent()!==true)
      throw Error('lease preference response unavailable');
    return JSON.parse(raw) as unknown;
  }finally{clearTimeout(timer);}
}

/** Explicit, parent-initiated discovery only. No polling and no grant on an
 * obsolete session or generation, even if the server response was successful. */
export async function discoverLeasePreferenceCapability(d:LeasePreferenceTransportDependencies,
  actorId:string,generation:number):Promise<TimedLeasePreferenceGrant|null>{
  try{
    const started=d.now();
    if(!uuid(actorId)||!time(generation)||!time(started))return null;
    const payload=await request(d,capabilityPath,'GET'),received=d.now();
    if(d.isCurrent()!==true)return null;
    return decodeLeasePreferenceCapability(payload,actorId,generation,started,received);
  }catch{return null;}
}

export function readBoundLeasePreferences(d:LeasePreferenceTransportDependencies,grant:PreferenceGrant){
  if(!validGrant(grant))return Promise.reject(Error('lease preference binding unavailable'));
  return request(d,preferencePath,'GET',{...grant});
}
export function saveBoundLeasePreferences(d:LeasePreferenceTransportDependencies,grant:PreferenceGrant,body:PreferenceEdit){
  if(!validGrant(grant))return Promise.reject(Error('lease preference binding unavailable'));
  return request(d,preferencePath,'POST',{...grant},{...body,leadDays:[...body.leadDays]});
}
