import type {AuditBridgePorts} from './adminAuditSignalEventBridge.ts';
import {adminAuditSignalView,type AuditCardScope} from './adminAuditSignalView.ts';

const GRANT_PATH='/api/admin/ops/audit-signals/grant';
const READ_PATH='/api/admin/ops/audit-signals/read';
const TTL=15000;
const unavailable=()=>({status:'not_available'} as const);
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const marker=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=160&&s.trim()===s&&!/[\u0000-\u001f\u007f]/.test(s);
export interface AuditGrantTransportPorts{
  now():number;
  sessionGeneration():string|null;
  bearer():string|null;
  // Must use the existing authenticated no-store transport, with no retries.
  request(method:'GET'|'POST',path:string,body?:unknown):Promise<unknown>;
}
type Pending={signal:AbortSignal;session:string;bearer:string;started:number;expires:number;
  fromMs:number;toMs:number;proof:string;ownerCapability:string;removeAbort:()=>void};
function decode(x:unknown){
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.getPrototypeOf(x)!==Object.prototype)return null;
  const r=x as Record<string,unknown>,keys=['status','fromMs','toMs','proof','ttlMs'];
  if(Object.keys(r).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(r,k))||r.status!=='available'||r.ttlMs!==TTL||
    !time(r.fromMs)||!time(r.toMs)||r.toMs<=r.fromMs||r.toMs-r.fromMs>31*86400000||r.fromMs%(r.toMs-r.fromMs)!==0||
    typeof r.proof!=='string'||!/^g1\.(0|[1-9][0-9]{0,15})\.[0-9a-f]{32}\.[0-9a-f]{64}$/.test(r.proof))return null;
  return {fromMs:r.fromMs,toMs:r.toMs,proof:r.proof};
}
/** Separate memory-only adapter. UI never receives the proof or bearer. */
export function createAdminAuditGrantTransport(p:AuditGrantTransportPorts):Pick<AuditBridgePorts,'acquire'|'read'>&{clear():void}{
  let pending:Pending|null=null,sequence=0,lastNow=-1,flight:object|null=null;
  function clock(){
    const n=p.now();
    if(!time(n)||n<lastNow){clear();return null;}
    lastNow=n;return n;
  }
  function drop(){
    const prev=pending;pending=null;
    if(prev){prev.proof='';prev.bearer='';prev.removeAbort();}
  }
  function clear(){flight=null;drop();}
  function live(session:string,bearer:string,signal:AbortSignal){
    return !signal.aborted&&marker(session)&&p.sessionGeneration()===session&&!!bearer&&p.bearer()===bearer;
  }
  async function acquire(session:string,signal:AbortSignal){
    clear();
    const started=clock(),bearer=p.bearer();
    if(started===null||started>8640000000000000-TTL||!bearer||!live(session,bearer,signal)||sequence>=Number.MAX_SAFE_INTEGER)return null;
    const generation=++sequence,request={};flight=request;
    try{
      const data=await p.request('GET',GRANT_PATH);
      if(flight!==request||!live(session,bearer,signal))return null;
      const verified=clock(),g=decode(data);
      if(verified===null||verified>=started+TTL||!g)return null;
      // Local marker is unrelated to the server proof and contains no identity.
      const ownerCapability='audit-local-'+generation;
      const onAbort=()=>{if(pending?.signal===signal)drop();};
      signal.addEventListener('abort',onAbort,{once:true});
      pending={signal,session,bearer,started,expires:started+TTL,fromMs:g.fromMs,toMs:g.toMs,
        proof:g.proof,ownerCapability,removeAbort:()=>signal.removeEventListener('abort',onAbort)};
      return {ownerCapability,sessionGeneration:session,fromMs:g.fromMs,toMs:g.toMs,verifiedAtMs:verified,expiresAtMs:started+TTL};
    }catch{return null;}
    finally{if(flight===request)flight=null;}
  }
  async function read(session:string,signal:AbortSignal){
    const g=pending;
    if(!g||g.signal!==signal||g.session!==session)return unavailable();
    const now=clock();
    if(now===null||now>=g.expires||!live(session,g.bearer,signal)){drop();return unavailable();}
    const {proof,bearer,fromMs,toMs,expires,ownerCapability}=g;
    drop(); // One local attempt. No retry even on a network failure.
    const request={};flight=request;
    try{
      const payload=await p.request('POST',READ_PATH,{proof});
      if(flight!==request||!live(session,bearer,signal))return unavailable();
      const received=clock();
      if(received===null||received>=expires)return unavailable();
      const scope:AuditCardScope={ownerCapability,sessionGeneration:session,requestGeneration:0,fromMs,toMs};
      const view=adminAuditSignalView(scope,{scope,startedAtMs:now,receivedAtMs:received,payload},received,true,true);
      if(view.status!=='available')return unavailable();
      return {status:'available' as const,coverage:'mapped_actions_only' as const,fromMs,toMs,counts:view.counts,unattributedEvents:view.unattributedEvents};
    }catch{return unavailable();}
    finally{if(flight===request)flight=null;}
  }
  return {acquire,read,clear};
}
