import {decodeStoTimeView,isStoTimeViewFresh,validStoTimeScope} from './stoEmployeeTimeView.ts';
import {sameStoTimeContext,type StoTimeCommandContext,type StoTimeCommand,type StoTimeSnapshot} from './stoEmployeeTimeCommand.ts';
import type {StoCorrectionCommand} from './stoEmployeeTimeCorrection.ts';

type Command=Readonly<StoTimeCommand|StoCorrectionCommand>;
type Lookup={stationId:string;employeeId:string;bookingId:string;requestId:string;fingerprint:string};
export type StoRecoveryEnvelope={version:1;context:StoTimeCommandContext;lookup:Lookup;expectedRevision:number};
export type StoRecoverySealed={version:1;iv:string;ciphertext:string};
export type StoRecoveryReceipt={requestId:string;state:'unconfirmed'}|
  {requestId:string;state:'confirmed';revision:number;recordedAtMs:number};
export type StoRecoverySessionFence={slot:string;actorId:string;sessionEpoch:string;key:CryptoKey;isCurrent:()=>boolean};
export type StoRecoveryFence={slot:string;context:StoTimeCommandContext;key:CryptoKey;isCurrent:()=>boolean};
export type StoRecoveryDiscoveryGrant=(context:Readonly<StoTimeCommandContext>)=>Promise<StoRecoveryFence|null>;
/** A trusted device storage adapter: one slot per authenticated session, not
 * per booking; reserve atomically returns existing or inserts candidate.
 * All operations check durable non-revocation of that exact session in the
 * same transaction. Commit before resolving; no overwrite or silent erase.
 * Missing storage, corruption, timeout or unknown commit must reject. */
export interface StoRecoveryStorage {
  reserve(slot:string,value:StoRecoverySealed):Promise<StoRecoverySealed>;
  read(slot:string):Promise<StoRecoverySealed|null>;
  removeExact(slot:string,value:StoRecoverySealed):Promise<boolean>;
}
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]+$/;
const keys=(raw:unknown,k:string)=>!!raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.keys(raw).sort().join(',')===k;
const revision=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=9999;
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const toHex=(v:Uint8Array)=>Array.from(v,x=>x.toString(16).padStart(2,'0')).join('');
function fromHex(v:string){return Uint8Array.from(v.match(/../g)??[],x=>parseInt(x,16));}
function requireSession(f:StoRecoverySessionFence){
  if(!/^[a-zA-Z0-9_-]{16,128}$/.test(f.slot)||
    !validStoTimeScope({stationId:f.actorId,employeeId:f.actorId,bookingId:f.actorId})||
    typeof f.sessionEpoch!=='string'||!f.sessionEpoch.trim()||f.sessionEpoch.length>256||
    f.isCurrent()!==true||f.key.type!=='secret'||f.key.extractable||
    f.key.algorithm.name!=='AES-GCM'||(f.key.algorithm as AesKeyAlgorithm).length!==256||
    !f.key.usages.includes('encrypt')||!f.key.usages.includes('decrypt'))throw Error('recovery unavailable');
}
function sessionOf(f:StoRecoveryFence):StoRecoverySessionFence{
  return {slot:f.slot,actorId:f.context.actorId,sessionEpoch:f.context.sessionEpoch,key:f.key,isCurrent:f.isCurrent};
}
function requireCurrent(f:StoRecoveryFence){
  if(!sameStoTimeContext(f.context,f.context))throw Error('recovery unavailable');
  requireSession(sessionOf(f));
}
const scope=(c:StoTimeCommandContext)=>({stationId:c.stationId,employeeId:c.employeeId,bookingId:c.bookingId});
function normalizeContext(c:StoTimeCommandContext):StoTimeCommandContext{
  if(!sameStoTimeContext(c,c))throw Error('invalid recovery context');
  return {...scope(c),actorId:c.actorId,sessionEpoch:c.sessionEpoch,authorityEpoch:c.authorityEpoch,mode:c.mode??'self'};
}
/** Exact parity with server stoTimeCommandKey, including Unicode UTF-8 and
 * trimmed correction reason. No plaintext fallback when WebCrypto is absent. */
export function stoRecoveryCommandKey(c:Command){
  if(!validStoTimeScope(c)||!uuid4.test(c.requestId)||!revision(c.expectedRevision)||
    !['start','pause','resume','finish','correct'].includes(c.action))throw Error('invalid command');
  if(c.action==='correct'){
    if(typeof c.reason!=='string'||!c.reason.trim()||c.reason.length>1000||!Array.isArray(c.intervals)||c.intervals.length>256)
      throw Error('invalid correction');
    let prior=0;
    for(const i of c.intervals){
      if(!time(i.startMs)||!time(i.endMs)||i.startMs<prior||i.endMs<=i.startMs)throw Error('invalid interval');
      prior=i.endMs;
    }
  }
  return JSON.stringify([c.stationId,c.employeeId,c.bookingId,c.requestId,c.expectedRevision,c.action,
    c.action==='correct'?[c.reason.trim(),c.intervals.map(i=>[i.startMs,i.endMs])]:null]);
}
export async function makeStoRecoveryEnvelope(c:Command,context:StoTimeCommandContext):Promise<StoRecoveryEnvelope>{
  const ctx=normalizeContext(context);
  if(c.stationId!==ctx.stationId||c.employeeId!==ctx.employeeId||c.bookingId!==ctx.bookingId||
    (c.action==='correct')!==(ctx.mode==='owner-correction'))throw Error('invalid command scope');
  const fingerprint=toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stoRecoveryCommandKey(c)))));
  return {version:1,context:ctx,lookup:{...scope(ctx),requestId:c.requestId,fingerprint},expectedRevision:c.expectedRevision};
}
export function decodeStoRecoveryEnvelope(raw:unknown,context:StoTimeCommandContext):StoRecoveryEnvelope{
  if(!keys(raw,'context,expectedRevision,lookup,version'))throw Error('invalid envelope');
  const e=raw as StoRecoveryEnvelope;
  if(e.version!==1||!revision(e.expectedRevision)||!keys(e.context,'actorId,authorityEpoch,bookingId,employeeId,mode,sessionEpoch,stationId')||
    !sameStoTimeContext(e.context,context)||!keys(e.lookup,'bookingId,employeeId,fingerprint,requestId,stationId')||
    e.lookup.stationId!==context.stationId||e.lookup.employeeId!==context.employeeId||e.lookup.bookingId!==context.bookingId||
    !uuid4.test(e.lookup.requestId)||!/^[0-9a-f]{64}$/.test(e.lookup.fingerprint))throw Error('invalid recovery scope');
  return {version:1,context:normalizeContext(e.context),lookup:{...e.lookup},expectedRevision:e.expectedRevision};
}
// AAD binds ciphertext to the opaque session slot and protocol purpose.
const aad=(f:{slot:string})=>new TextEncoder().encode(JSON.stringify(['traksos-sto-receipt-v1',f.slot]));
export function checkedSealed(raw:unknown):StoRecoverySealed{
  if(!keys(raw,'ciphertext,iv,version'))throw Error('invalid sealed record');
  const s=raw as StoRecoverySealed;
  if(s.version!==1||typeof s.iv!=='string'||s.iv.length!==24||!hex.test(s.iv)||
    typeof s.ciphertext!=='string'||s.ciphertext.length<32||s.ciphertext.length>8192||
    s.ciphertext.length%2!==0||!hex.test(s.ciphertext))throw Error('invalid sealed record');
  return {...s};
}
export async function sealStoRecovery(e:StoRecoveryEnvelope,f:StoRecoveryFence):Promise<StoRecoverySealed>{
  requireCurrent(f);
  const clean=decodeStoRecoveryEnvelope(e,f.context),iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(f),tagLength:128},f.key,
    new TextEncoder().encode(JSON.stringify(clean)));
  requireCurrent(f);
  return checkedSealed({version:1,iv:toHex(iv),ciphertext:toHex(new Uint8Array(ciphertext))});
}
// Session-only decryption is private. Scope is never returned before an
// independent, current booking-level recovery grant has been obtained.
async function openSessionEnvelope(raw:unknown,f:StoRecoverySessionFence):Promise<StoRecoveryEnvelope>{
  requireSession(f);
  const s=checkedSealed(raw);
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromHex(s.iv),additionalData:aad(f),tagLength:128},f.key,fromHex(s.ciphertext));
  requireSession(f);
  const parsed:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!keys(parsed,'context,expectedRevision,lookup,version'))throw Error('invalid envelope');
  const ctx=(parsed as StoRecoveryEnvelope).context;
  if(!ctx||ctx.actorId!==f.actorId||ctx.sessionEpoch!==f.sessionEpoch)
    throw Error('recovery session mismatch');
  return decodeStoRecoveryEnvelope(parsed,ctx);
}
export async function openStoRecovery(raw:unknown,f:StoRecoveryFence):Promise<StoRecoveryEnvelope>{
  requireCurrent(f);
  const envelope=await openSessionEnvelope(raw,sessionOf(f));
  requireCurrent(f);
  return decodeStoRecoveryEnvelope(envelope,f.context);
}
export function decodeStoRecoveryReceipt(raw:unknown,e:StoRecoveryEnvelope):StoRecoveryReceipt{
  if(keys(raw,'requestId,state')){
    const r=raw as StoRecoveryReceipt;
    if(r.requestId===e.lookup.requestId&&r.state==='unconfirmed')return {...r};
  }
  if(keys(raw,'recordedAtMs,requestId,revision,state')){
    const r=raw as Extract<StoRecoveryReceipt,{state:'confirmed'}>;
    if(r.requestId===e.lookup.requestId&&r.state==='confirmed'&&r.revision===e.expectedRevision+1&&time(r.recordedAtMs))return {...r};
  }
  throw Error('invalid recovery receipt');
}
const sameSealed=(a:StoRecoverySealed,b:StoRecoverySealed)=>a.version===b.version&&a.iv===b.iv&&a.ciphertext===b.ciphertext;
/** No send/retry method. A parent must reserve durably BEFORE initial send.
 * On restore, only a read-only receipt request is allowed. */
export class StoTimeRecovery {
  constructor(private store:StoRecoveryStorage){}
  async reserve(command:Command,f:StoRecoveryFence){
    requireCurrent(f);
    const envelope=await makeStoRecoveryEnvelope(command,f.context),sealed=await sealStoRecovery(envelope,f);
    const actual=checkedSealed(await this.store.reserve(f.slot,sealed));
    requireCurrent(f);
    const stored=await openStoRecovery(actual,f);
    if(JSON.stringify(stored)!==JSON.stringify(envelope))throw Error('unresolved operation already exists');
    return stored;
  }
  /** Trusted session controller only. The grant callback sees the minimum
   * decrypted context, never the command fingerprint or receipt identity.
   * It must resolve current authority independently of the stored hint. */
  async discover(f:StoRecoverySessionFence,authorize:StoRecoveryDiscoveryGrant){
    requireSession(f);
    const raw=await this.store.read(f.slot);
    requireSession(f);
    if(raw===null)return null;
    const sealed=checkedSealed(raw),envelope=await openSessionEnvelope(sealed,f);
    const hint=Object.freeze({...envelope.context});
    const grant=await authorize(hint);
    requireSession(f);
    if(!grant||grant.slot!==f.slot||grant.key!==f.key||
      !sameStoTimeContext(grant.context,hint))throw Error('recovery grant unavailable');
    requireCurrent(grant);
    const latest=await this.store.read(f.slot);
    requireSession(f);requireCurrent(grant);
    if(!latest||!sameSealed(checkedSealed(latest),sealed))throw Error('recovery record changed');
    // No command, digest, request ID, key or fence is exposed to navigation.
    return Object.freeze({...hint});
  }
  async inspect(f:StoRecoveryFence,lookupReceipt:(lookup:Lookup)=>Promise<unknown>,now:()=>number){
    requireCurrent(f);
    const raw=await this.store.read(f.slot);
    requireCurrent(f);
    if(raw===null)return null;
    const sealed=checkedSealed(raw),envelope=await openStoRecovery(sealed,f);
    const receipt=Object.freeze(decodeStoRecoveryReceipt(await lookupReceipt({...envelope.lookup}),envelope));
    requireCurrent(f);
    const receivedAt=now();
    if(!Number.isFinite(receivedAt)||receivedAt<0)throw Error('invalid local clock');
    const latest=await this.store.read(f.slot);
    requireCurrent(f);
    if(!latest||!sameSealed(checkedSealed(latest),sealed))throw Error('recovery record changed');
    // No raw correction data, no blind replay. A confirmed receipt may clear
    // only after a new fresh independent summary observed after this receipt.
    return Object.freeze({receipt,reconcile:async(s:StoTimeSnapshot,at:number)=>{
      requireCurrent(f);
      if(receipt.state!=='confirmed'||s.receivedAt<receivedAt||
        !isStoTimeViewFresh(receivedAt,at)||!isStoTimeViewFresh(s.receivedAt,at))return false;
      const view=decodeStoTimeView(s.value,f.context);
      if(view.revision<receipt.revision)return false;
      const removed=await this.store.removeExact(f.slot,sealed);
      requireCurrent(f);
      return removed;
    }});
  }
}
